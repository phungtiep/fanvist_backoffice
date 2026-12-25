import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase.js";
import { formatVND, getPaymentStatusMeta } from "../utils/formatters.js";

import {
  HiOutlineCalendar,
  HiClipboardCopy,
  HiX,
  HiLogout,
  HiChevronDown,
  HiChevronUp,
  HiUser,
  HiPhone,
  HiLocationMarker,
  HiCurrencyDollar,
  HiClock,
  HiAnnotation,
} from "react-icons/hi";

export default function DriverDashboard() {
  /* ========================= AUTH ========================= */
  const driver = JSON.parse(localStorage.getItem("driver"));
  const driverId = driver?.id;

  if (!driverId) {
    return (
      <div className="text-center p-10 text-white text-lg">
        Chưa đăng nhập...
      </div>
    );
  }

  /* ========================= STATES ========================= */
  const [tab, setTab] = useState("trips");

  const [assignments, setAssignments] = useState([]);
  const [groupedAssignments, setGroupedAssignments] = useState({});
  const [openDay, setOpenDay] = useState({});
  const [selectedTripMonth, setSelectedTripMonth] = useState("");

  const [salaryList, setSalaryList] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState("");
  const [openSalaryDay, setOpenSalaryDay] = useState({});

  const [modalTrip, setModalTrip] = useState(null);
  const [showPayForm, setShowPayForm] = useState(false);
  const [payForm, setPayForm] = useState({
    amount: "",
    method: "cash",
    note: "",
    receipt_base64: "",
    receipt_type: "",
    receipt_name: "",
  });
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [toast, setToast] = useState(null);

  function showToast(msg, type = "success") {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  }

  function openTripModal(trip) {
    setModalTrip(trip);
    setShowPayForm(false);
    const remaining = trip?.remaining_amount ?? (trip?.total_price || 0);
    setPayForm({
      amount: remaining > 0 ? String(remaining) : "",
      method: "cash",
      note: "",
      receipt_base64: "",
      receipt_type: "",
      receipt_name: "",
    });
  }

  function handleReceiptFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      return showToast("Ảnh biên lai tối đa 5MB!", "error");
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPayForm((prev) => ({
        ...prev,
        receipt_base64: String(reader.result || ""),
        receipt_type: file.type,
        receipt_name: file.name,
      }));
    };
    reader.readAsDataURL(file);
  }

  async function handleDriverCollect(e) {
    e.preventDefault();
    if (!modalTrip) return;

    const numericAmount = Math.round(Number(payForm.amount));
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return showToast("Số tiền thu phải lớn hơn 0!", "error");
    }

    const bookingId = modalTrip.booking_id || modalTrip.id;
    setPaySubmitting(true);
    try {
      let ok = false;
      let errMsg = "";

      // Try Vercel API route first (supports optional receipt upload)
      try {
        const res = await fetch("/api/driver-payment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            driver_id: driverId,
            booking_id: bookingId,
            amount: numericAmount,
            method: payForm.method,
            note: payForm.note,
            receipt_base64: payForm.receipt_base64 || undefined,
            receipt_type: payForm.receipt_type || undefined,
          }),
        });

        const text = await res.text();
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }

        if (res.ok && json?.success) {
          ok = true;
        } else if (res.status === 404 && !payForm.receipt_base64) {
          // Local Vite dev fallback when serverless API routes aren't mounted
          const { error: rpcErr } = await supabase.rpc("driver_record_payment", {
            p_driver_id: driverId,
            p_booking_id: bookingId,
            p_amount: numericAmount,
            p_method: payForm.method,
            p_note: payForm.note?.trim() || null,
            p_receipt_url: null,
            p_paid_at: new Date().toISOString(),
          });
          if (rpcErr) errMsg = rpcErr.message;
          else ok = true;
        } else {
          errMsg = json?.error || "Không thể gửi xác nhận thu tiền.";
        }
      } catch (networkErr) {
        if (!payForm.receipt_base64) {
          const { error: rpcErr } = await supabase.rpc("driver_record_payment", {
            p_driver_id: driverId,
            p_booking_id: bookingId,
            p_amount: numericAmount,
            p_method: payForm.method,
            p_note: payForm.note?.trim() || null,
            p_receipt_url: null,
            p_paid_at: new Date().toISOString(),
          });
          if (rpcErr) errMsg = rpcErr.message;
          else ok = true;
        } else {
          errMsg = networkErr.message || "Lỗi kết nối.";
        }
      }

      if (!ok) {
        showToast(errMsg || "Ghi nhận thu tiền thất bại!", "error");
        return;
      }

      showToast("Đã xác nhận thu tiền khách! Chờ admin đối soát.");
      setShowPayForm(false);
      await loadTrips();
      setModalTrip((prev) => {
        if (!prev) return null;
        const nextPaid = Number(prev.paid_amount || 0) + numericAmount;
        const total = Number(prev.total_price || 0);
        const nextRem = total - nextPaid;
        const nextStatus =
          nextPaid <= 0
            ? "unpaid"
            : total > 0 && nextPaid > total
              ? "overpaid"
              : total > 0 && nextPaid === total
                ? "paid"
                : total === 0
                  ? "paid"
                  : "partial";
        return {
          ...prev,
          paid_amount: nextPaid,
          remaining_amount: nextRem,
          payment_status: nextStatus,
        };
      });
    } finally {
      setPaySubmitting(false);
    }
  }

  /* ⭐ ROUTES DATA */
  const [routes, setRoutes] = useState([]);

  const today = new Date().toISOString().slice(0, 10);

  /* ========================= HELPERS ========================= */
  function formatDateVN(dateStr) {
    if (!dateStr) return "--/--/----";
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "--/--/----";
    return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
  }

  function getRouteName(code) {
    const r = routes.find((x) => x.code === code);
    return r ? r.name_vi || r.name || code : code;
  }

  /* ========================= LOAD ROUTES ========================= */
  async function loadRoutes() {
    try {
      const res = await fetch("/api/routes");
      const json = await res.json();
      if (json.routes) setRoutes(json.routes);
    } catch (err) {
      console.error("Load routes error:", err);
    }
  }

  /* ========================= LOAD TRIPS ========================= */
  async function loadTrips() {
    try {
      const res = await fetch(`/api/drivertrips?driver_id=${driverId}`);
      const json = await res.json();

      if (!Array.isArray(json)) return;

      const cleaned = json.filter((row) => row.date);

      cleaned.sort((a, b) => {
        if (a.date === today) return -1;
        if (b.date === today) return 1;
        return new Date(a.date) - new Date(b.date);
      });

      setAssignments(cleaned);

      const grouped = cleaned.reduce((acc, b) => {
        const d = b.date;
        if (!acc[d]) acc[d] = [];
        acc[d].push(b);
        return acc;
      }, {});

      const sortedGrouped = Object.fromEntries(
        Object.entries(grouped).sort(([d1], [d2]) => {
          if (d1 === today) return -1;
          if (d2 === today) return 1;
          return new Date(d1) - new Date(d2);
        })
      );

      setGroupedAssignments(sortedGrouped);

      const months = [...new Set(cleaned.map((b) => b.date.slice(0, 7)))].sort();

      if (!selectedTripMonth) {
        const currentMonth = new Date().toISOString().slice(0, 7);
        if (months.includes(currentMonth)) {
          setSelectedTripMonth(currentMonth);
        } else {
          setSelectedTripMonth(months.at(-1));
        }
      }
    } catch (e) {
      console.error("Trips API error:", e);
    }
  }

  /* ========================= LOAD SALARY ========================= */
  async function loadSalary() {
    try {
      const res = await fetch(`/api/driversalary?driver_id=${driverId}`);
      const json = await res.json();

      if (!Array.isArray(json)) return;

      const cleaned = json.filter((row) => row.date);

      cleaned.sort((a, b) => {
        if (a.date === today) return -1;
        if (b.date === today) return 1;
        return new Date(a.date) - new Date(b.date);
      });

      setSalaryList(cleaned);

      const salaryMonths = [
        ...new Set(cleaned.map((b) => b.date.slice(0, 7))),
      ].sort();

      if (!selectedMonth) {
        const current = new Date().toISOString().slice(0, 7);
        if (salaryMonths.includes(current)) setSelectedMonth(current);
        else setSelectedMonth(salaryMonths.at(-1));
      }
    } catch (e) {
      console.error("Salary API error:", e);
    }
  }

  /* ========================= INIT ========================= */
  useEffect(() => {
    loadRoutes();
    loadTrips();
    loadSalary();
  }, []);

  useEffect(() => {
    if (tab === "salary") loadSalary();
  }, [tab]);

  /* ========================= GROUPING ========================= */
  const tripsByMonth = assignments.reduce((acc, b) => {
    const m = b.date.slice(0, 7);
    if (!acc[m]) acc[m] = [];
    acc[m].push(b);
    return acc;
  }, {});

  const groupedByMonth = salaryList.reduce((acc, b) => {
    const m = b.date.slice(0, 7);
    if (!acc[m]) acc[m] = [];
    acc[m].push(b);
    return acc;
  }, {});

  Object.keys(groupedByMonth).forEach((month) => {
    groupedByMonth[month] = Object.values(
      groupedByMonth[month].reduce((acc, b) => {
        const d = b.date;

        if (!acc[d]) {
          acc[d] = { date: d, revenue: 0, driverPay: 0, trips: [] };
        }

        acc[d].revenue += b.total_price || 0;
        acc[d].driverPay += b.driver_pay || 0;
        acc[d].trips.push(b);

        return acc;
      }, {})
    );

    groupedByMonth[month].sort((a, b) => {
      if (a.date === today) return -1;
      if (b.date === today) return 1;
      return new Date(a.date) - new Date(b.date);
    });
  });

  const sortedMonths = Object.keys(groupedByMonth).sort();

  /* ========================= LOGOUT ========================= */
  function logout() {
    localStorage.removeItem("driver");
    window.location.href = "/driver-login";
  }

  /* ========================= UI ========================= */
  return (
    <div className="min-h-screen bg-slate-900 text-white p-6">

      {/* ================= HEADER ================= */}
      <div className="mb-8">
        <div className="flex items-center gap-4 bg-gradient-to-r from-emerald-600 to-emerald-500 p-4 rounded-2xl shadow-lg">
          <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-white shadow">
            <img src={driver.avatar_url} alt="avatar" className="w-full h-full object-cover" />
          </div>

          <div className="flex-1">
            <h1 className="text-xl font-bold text-white">Xin chào, {driver.full_name}</h1>
            <p className="text-white/80 text-sm">{driver.phone}</p>
            <p className="text-white/60 text-xs">Bảng điều khiển tài xế</p>
          </div>

          <button
            onClick={logout}
            className="px-3 py-2 bg-red-500 hover:bg-red-600 text-white text-sm rounded-xl shadow-md flex items-center gap-1"
          >
            <HiLogout className="text-lg" /> Thoát
          </button>
        </div>
      </div>

      {/* ================= TABS ================= */}
      <div className="flex gap-3 mb-6">
        <button
          className={`flex-1 px-4 py-3 rounded-xl font-semibold shadow ${
            tab === "trips"
              ? "bg-emerald-600 text-white shadow-lg"
              : "bg-slate-800 text-slate-300"
          }`}
          onClick={() => setTab("trips")}
        >
          📅 Chuyến được phân công
        </button>

        <button
          className={`flex-1 px-4 py-3 rounded-xl font-semibold shadow ${
            tab === "salary"
              ? "bg-emerald-600 text-white shadow-lg"
              : "bg-slate-800 text-slate-300"
          }`}
          onClick={() => setTab("salary")}
        >
          💰 Bảng lương
        </button>
      </div>

      {/* ================ TRIPS LIST ================ */}
      {tab === "trips" && (
        <div className="space-y-4">

          {/* MONTH FILTER */}
          {Object.keys(tripsByMonth).length > 0 && (
            <select
              className="bg-slate-800 border border-slate-700 p-3 rounded-xl mb-4"
              value={selectedTripMonth}
              onChange={(e) => setSelectedTripMonth(e.target.value)}
            >
              {Object.keys(tripsByMonth).sort().map((m) => (
                <option key={m} value={m}>
                  Tháng {m.slice(5, 7)}/{m.slice(0, 4)}
                </option>
              ))}
            </select>
          )}

          {selectedTripMonth &&
            Object.entries(groupedAssignments)
              .filter(([date]) => date.startsWith(selectedTripMonth))
              .map(([date, list]) => (
                <div key={date} className="border border-slate-700 rounded-xl">

                  <button
                    className="w-full flex items-center justify-between p-4 bg-slate-800"
                    onClick={() =>
                      setOpenDay((prev) => ({ ...prev, [date]: !prev[date] }))
                    }
                  >
                    <div className="flex items-center gap-3">
                      <HiOutlineCalendar className="text-2xl text-red-300" />
                      <span className="font-semibold text-lg">
                        {formatDateVN(date)} — {list.length} chuyến
                      </span>
                    </div>

                    {openDay[date] ? <HiChevronUp /> : <HiChevronDown />}
                  </button>

                  {openDay[date] && (
                    <div className="p-4 space-y-4 bg-slate-900">
                      {list.map((b) => {
                        const payMeta = getPaymentStatusMeta(b.payment_status);
                        const remaining = b.remaining_amount ?? (b.total_price || 0);
                        return (
                        <div
                          key={b.booking_id || b.id}
                          className="p-4 rounded-lg bg-slate-800 border border-slate-700 cursor-pointer hover:bg-slate-700"
                          onClick={() => openTripModal(b)}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-mono text-xs text-sky-300">
                              {b.booking_code || "—"}
                            </span>
                            <span className={`px-2 py-0.5 text-[10px] rounded border ${payMeta.className}`}>
                              {payMeta.label}
                            </span>
                          </div>
                          <div className="text-lg font-semibold">
                            {getRouteName(b.route)}
                          </div>

                          <div className="text-slate-400 text-sm">
                            {b.time} • {formatVND(b.total_price)}
                          </div>
                          <div className="text-xs text-slate-300 mt-1">
                            Đã thu: <span className="text-emerald-400">{formatVND(b.paid_amount)}</span>
                            {" • "}
                            Còn thu: <span className={remaining > 0 ? "text-amber-300 font-semibold" : "text-slate-400"}>{formatVND(remaining)}</span>
                            {b.is_locked && (
                              <span className="ml-2 text-amber-300">• Đã khóa</span>
                            )}
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
        </div>
      )}

      {/* ================ SALARY ================ */}
      {tab === "salary" && (
        <div className="space-y-6">

          <h2 className="text-2xl font-bold">💰 Lương theo tháng</h2>

          {sortedMonths.length > 0 ? (
            <select
              className="bg-slate-800 border border-slate-700 p-3 rounded-xl mb-3"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
            >
              {sortedMonths.map((m) => (
                <option key={m} value={m}>
                  Tháng {m.slice(5, 7)}/{m.slice(0, 4)}
                </option>
              ))}
            </select>
          ) : (
            <div className="text-slate-400">Chưa có lương được duyệt.</div>
          )}

          {selectedMonth && groupedByMonth[selectedMonth] && (
            <div className="p-5 rounded-xl bg-gradient-to-br from-slate-800 to-slate-700 border border-slate-600 shadow-lg">
              <h3 className="text-xl font-bold mb-3">
                Tổng lương tháng{" "}
                <span className="text-blue-400">
                  {selectedMonth.slice(5, 7)}/{selectedMonth.slice(0, 4)}
                </span>
              </h3>

              {(() => {
                let revenue = 0,
                  pay = 0,
                  trips = 0;

                groupedByMonth[selectedMonth].forEach((d) => {
                  revenue += d.revenue;
                  pay += d.driverPay;
                  trips += d.trips.length;
                });

                return (
                  <div className="space-y-2">
                    <p>
                      <strong>Doanh thu: </strong>
                      {revenue.toLocaleString("vi-VN")} đ
                    </p>

                    <p className="text-green-400 font-semibold">
                      <strong>Tài xế nhận: </strong>
                      {pay.toLocaleString("vi-VN")} đ
                    </p>

                    <p>
                      <strong>Số chuyến đã duyệt:</strong> {trips}
                    </p>

                    <p>
                      <strong>Số ngày có chuyến:</strong>{" "}
                      {groupedByMonth[selectedMonth].length}
                    </p>
                  </div>
                );
              })()}
            </div>
          )}

          {selectedMonth && (
            <div className="bg-slate-800 border border-slate-700 rounded-xl overflow-hidden">
              <table className="w-full text-left">
                <thead className="bg-slate-700 text-slate-300">
                  <tr>
                    <th className="p-3">Ngày</th>
                    <th className="p-3">Doanh thu</th>
                    <th className="p-3">Tài xế nhận</th>
                  </tr>
                </thead>

                <tbody>
                  {groupedByMonth[selectedMonth].map((row) => (
                    <>
                      <tr
                        key={row.date}
                        className="cursor-pointer hover:bg-slate-700"
                        onClick={() =>
                          setOpenSalaryDay((prev) => ({
                            ...prev,
                            [row.date]: !prev[row.date],
                          }))
                        }
                      >
                        <td className="p-3">{formatDateVN(row.date)}</td>
                        <td className="p-3">
                          {row.revenue.toLocaleString("vi-VN")} đ
                        </td>
                        <td className="p-3 text-green-400 font-semibold">
                          {row.driverPay.toLocaleString("vi-VN")} đ
                        </td>
                      </tr>

                      {openSalaryDay[row.date] && (
                        <tr>
                          <td colSpan={3} className="bg-slate-900 p-4">
                            <div className="space-y-4">
                              {row.trips.map((t) => (
                                <div
                                  key={t.booking_id || t.id}
                                  className="p-4 rounded-lg bg-slate-800 border border-slate-700 cursor-pointer hover:bg-slate-700"
                                  onClick={() => openTripModal(t)}
                                >
                                  <div className="text-xs font-mono text-sky-300 mb-0.5">
                                    {t.booking_code || "—"}
                                  </div>
                                  <div className="text-lg font-semibold">
                                    {getRouteName(t.route)}
                                  </div>
                                  <div className="text-slate-400">
                                    {t.time} • {formatVND(t.total_price)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ================ POPUP ================= */}
      {modalTrip && (
        <div className="fixed inset-0 bg-black/50 flex justify-center items-center z-50 p-4">
          <div className="bg-slate-800 w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl p-6 relative border border-slate-600">

            <button
              className="absolute top-3 right-3 text-xl"
              onClick={() => setModalTrip(null)}
            >
              <HiX />
            </button>

            <div className="flex items-center gap-2 flex-wrap mb-1">
              {modalTrip.booking_code && (
                <span className="px-2 py-0.5 text-xs font-mono rounded bg-slate-900 border border-slate-600 text-sky-300">
                  {modalTrip.booking_code}
                </span>
              )}
              <span
                className={`px-2 py-0.5 text-xs rounded border ${
                  getPaymentStatusMeta(modalTrip.payment_status).className
                }`}
              >
                {getPaymentStatusMeta(modalTrip.payment_status).label}
              </span>
            </div>

            <h2 className="text-2xl font-bold mb-4">
              {getRouteName(modalTrip.route)}
            </h2>

            <div className="space-y-4 text-sm">

              <div className="flex items-center gap-3">
                <HiUser />
                <span>Tên khách: {modalTrip.full_name}</span>
              </div>

              <div className="flex items-center gap-3">
                <HiPhone />
                <span>SĐT: {modalTrip.phone}</span>

                <a
                  href={`tel:${modalTrip.phone}`}
                  className="p-2 bg-green-600 hover:bg-green-500 rounded text-white text-sm"
                >
                  📞 Gọi
                </a>

                <a
                  href={`https://zalo.me/${modalTrip.phone}`}
                  target="_blank"
                  className="p-2 bg-blue-600 hover:bg-blue-500 rounded text-white text-sm"
                >
                  💬 Zalo
                </a>

                <button
                  onClick={() =>
                    navigator.clipboard.writeText(modalTrip.phone)
                  }
                  className="p-2 bg-slate-700 hover:bg-slate-600 rounded"
                >
                  <HiClipboardCopy />
                </button>
              </div>

              <div className="flex items-center gap-3">
                <HiOutlineCalendar />
                <span>Ngày đi: {formatDateVN(modalTrip.date)}</span>
              </div>

              <div className="flex items-center gap-3">
                <HiClock />
                <span>Giờ đi: {modalTrip.time}</span>
              </div>

              <div className="flex items-center gap-3">
                <HiLocationMarker />
                <span>Điểm đón: {modalTrip.pickup_place || "—"}</span>
              </div>

              {modalTrip.pickup_place && (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                    modalTrip.pickup_place
                  )}`}
                  target="_blank"
                  className="block mt-1 bg-emerald-600 hover:bg-emerald-500 px-3 py-2 rounded text-center text-white text-sm"
                >
                  📍 Mở Google Maps dẫn đường
                </a>
              )}

              <div className="flex items-center gap-3">
                <HiLocationMarker />
                <span>Điểm trả: {modalTrip.dropoff_place || "—"}</span>
              </div>

              <div className="flex items-center gap-3">
                <HiUser />
                <span>Loại xe: {modalTrip.car_type}</span>
              </div>

              <div className="flex items-center gap-3">
                <HiAnnotation />
                <span>Ghi chú: {modalTrip.note || "—"}</span>
              </div>

              <div className="flex items-center gap-3 text-green-400 font-bold text-xl">
                <HiCurrencyDollar />
                <span>{formatVND(modalTrip.total_price)}</span>
              </div>

              <div className="grid grid-cols-2 gap-2 p-3 rounded-lg bg-slate-900/70 border border-slate-700 text-xs">
                <div>
                  <div className="text-slate-400">Đã thu</div>
                  <div className="text-emerald-400 font-bold text-sm">
                    {formatVND(modalTrip.paid_amount)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Còn phải thu</div>
                  <div className="text-amber-300 font-bold text-sm">
                    {formatVND(modalTrip.remaining_amount ?? modalTrip.total_price)}
                  </div>
                </div>
              </div>

              {modalTrip.is_locked ? (
                <div className="p-3 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs">
                  Chuyến này đã được admin đối soát và khóa.
                </div>
              ) : !showPayForm ? (
                <button
                  type="button"
                  onClick={() => setShowPayForm(true)}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                >
                  Xác nhận đã thu tiền khách
                </button>
              ) : (
                <form
                  onSubmit={handleDriverCollect}
                  className="p-4 rounded-xl bg-slate-900 border border-emerald-500/40 space-y-3"
                >
                  <div className="font-semibold text-emerald-300">
                    Xác nhận thu tiền khách
                  </div>
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">
                      Số tiền đã thu (VND)
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1000"
                      required
                      className="w-full p-2 rounded bg-slate-800 border border-slate-600 text-white"
                      value={payForm.amount}
                      onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">
                      Hình thức thu
                    </label>
                    <select
                      className="w-full p-2 rounded bg-slate-800 border border-slate-600 text-white"
                      value={payForm.method}
                      onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}
                    >
                      <option value="cash">Tiền mặt</option>
                      <option value="transfer">Chuyển khoản</option>
                      <option value="card">Thẻ</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">
                      Ghi chú
                    </label>
                    <input
                      type="text"
                      className="w-full p-2 rounded bg-slate-800 border border-slate-600 text-white"
                      placeholder="VD: Khách chuyển khoản / tiền mặt đủ"
                      value={payForm.note}
                      onChange={(e) => setPayForm({ ...payForm, note: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">
                      Ảnh biên lai (tùy chọn, tối đa 5MB)
                    </label>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/heic"
                      onChange={handleReceiptFile}
                      className="text-xs text-slate-300 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:bg-slate-700 file:text-white"
                    />
                    {payForm.receipt_name && (
                      <div className="text-[11px] text-emerald-400 mt-1">
                        Đã chọn: {payForm.receipt_name}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowPayForm(false)}
                      className="flex-1 py-2 rounded-lg bg-slate-700 hover:bg-slate-600"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={paySubmitting}
                      className="flex-1 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold disabled:opacity-50"
                    >
                      {paySubmitting ? "Đang gửi..." : "Gửi xác nhận"}
                    </button>
                  </div>
                </form>
              )}

            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          className={`fixed top-5 right-5 px-4 py-2 rounded shadow-lg text-white z-[9999] ${
            toast.type === "success" ? "bg-emerald-600" : "bg-red-600"
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
