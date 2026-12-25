// src/pages/DashboardToday.jsx
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase.js";
import BookingPaymentsModal from "../components/BookingPaymentsModal.jsx";
import {
  formatVND,
  formatDateVN,
  formatLocalDate,
  getBookingStatusMeta,
  getPaymentStatusMeta,
} from "../utils/formatters.js";
import {
  HiCalendarDays,
  HiBanknotes,
  HiExclamationTriangle,
  HiArrowPath,
  HiTruck,
} from "react-icons/hi2";

export default function DashboardToday() {
  const today = formatLocalDate(new Date());
  const [loading, setLoading] = useState(true);
  const [todayBookings, setTodayBookings] = useState([]);
  const [unpaidBookings, setUnpaidBookings] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [todayPaidTotal, setTodayPaidTotal] = useState(0);
  const [paymentBookingId, setPaymentBookingId] = useState(null);
  const [toast, setToast] = useState(null);

  function showToast(message, type = "success") {
    setToast({ message, type });
    setTimeout(() => setToast(null), 2500);
  }

  async function loadDashboard() {
    setLoading(true);
    try {
      const startIso = new Date(`${today}T00:00:00`).toISOString();
      const endIso = new Date(`${today}T23:59:59.999`).toISOString();

      const [
        { data: dBookings },
        { data: dUnpaid },
        { data: dPayments },
        { data: dDrivers },
        { data: dVehicles },
        { data: dRoutes },
      ] = await Promise.all([
        supabase
          .from("bookings")
          .select("*")
          .eq("date", today)
          .order("time", { ascending: true }),
        supabase
          .from("bookings")
          .select("*")
          .in("payment_status", ["unpaid", "partial"])
          .gt("total_price", 0)
          .order("date", { ascending: false })
          .limit(100),
        supabase
          .from("booking_payments")
          .select("amount, payment_type")
          .eq("is_deleted", false)
          .gte("paid_at", startIso)
          .lte("paid_at", endIso),
        supabase.from("drivers").select("id, full_name, phone, license_expiry, is_active").order("full_name"),
        supabase.from("vehicles").select("*").order("plate_number"),
        supabase.from("routes").select("code, name"),
      ]);

      setTodayBookings(dBookings || []);
      setUnpaidBookings(dUnpaid || []);
      setDrivers(dDrivers || []);
      setVehicles(dVehicles || []);
      setRoutes(dRoutes || []);

      const paidSum = (dPayments || []).reduce(
        (s, p) => s + (p.payment_type === "refund" ? -Number(p.amount) : Number(p.amount)),
        0
      );
      setTodayPaidTotal(paidSum);
    } catch (err) {
      console.error("Dashboard load error:", err);
      showToast("Không tải được dữ liệu tổng quan!", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  const getRouteName = (code) => routes.find((r) => r.code === code)?.name || code;
  const getDriverName = (id) => drivers.find((d) => d.id === id)?.full_name || "Chưa phân công";

  const totalDebt = useMemo(
    () => unpaidBookings.reduce((s, b) => s + Math.max(Number(b.remaining_amount ?? b.total_price ?? 0), 0), 0),
    [unpaidBookings]
  );

  const byDriverToday = useMemo(() => {
    const map = new Map();
    todayBookings.forEach((b) => {
      const name = getDriverName(b.driver_id);
      if (!map.has(name)) map.set(name, { name, count: 0, total: 0, remaining: 0 });
      const row = map.get(name);
      row.count += 1;
      row.total += Number(b.total_price || 0);
      row.remaining += Math.max(Number(b.remaining_amount ?? b.total_price ?? 0), 0);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [todayBookings, drivers]);

  // Warnings: vehicles or driver licenses expiring within 30 days
  const expiryWarnings = useMemo(() => {
    const items = [];
    const now = new Date();
    const soon = new Date();
    soon.setDate(now.getDate() + 30);

    const checkDate = (dateStr, label, subject) => {
      if (!dateStr) return;
      const d = new Date(dateStr);
      if (Number.isNaN(d.getTime())) return;
      if (d <= soon) {
        const expired = d < new Date(today);
        items.push({ label, subject, date: dateStr, expired });
      }
    };

    vehicles.forEach((v) => {
      checkDate(v.inspection_expiry, "Đăng kiểm", `Xe ${v.plate_number}`);
      checkDate(v.insurance_expiry, "Bảo hiểm", `Xe ${v.plate_number}`);
      checkDate(v.next_maintenance_date, "Bảo dưỡng", `Xe ${v.plate_number}`);
      checkDate(v.next_oil_change_date, "Thay nhớt", `Xe ${v.plate_number}`);
      checkDate(v.road_fee_expiry, "Phí đường bộ", `Xe ${v.plate_number}`);
    });

    drivers.forEach((d) => {
      checkDate(d.license_expiry, "Bằng lái", `Tài xế ${d.full_name}`);
    });

    return items.sort((a, b) => a.date.localeCompare(b.date));
  }, [vehicles, drivers, today]);

  return (
    <div className="p-6 text-slate-200 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Tổng quan hôm nay</h1>
          <p className="text-sm text-slate-400">Ngày {formatDateVN(today)}</p>
        </div>
        <button
          onClick={loadDashboard}
          className="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-sm flex items-center gap-2"
        >
          <HiArrowPath className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          Làm mới
        </button>
      </div>

      {/* KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="Chuyến hôm nay"
          value={`${todayBookings.length} chuyến`}
          icon={<HiCalendarDays className="w-7 h-7 text-sky-400" />}
          color="text-sky-300"
        />
        <KpiCard
          title="Doanh thu đã thu hôm nay"
          value={formatVND(todayPaidTotal)}
          icon={<HiBanknotes className="w-7 h-7 text-emerald-400" />}
          color="text-emerald-400"
        />
        <KpiCard
          title="Công nợ còn phải thu"
          value={formatVND(totalDebt)}
          subtitle={`${unpaidBookings.length} chuyến chưa thu đủ`}
          icon={<HiExclamationTriangle className="w-7 h-7 text-rose-400" />}
          color="text-rose-400"
        />
        <KpiCard
          title="Cảnh báo hết hạn (≤30 ngày)"
          value={`${expiryWarnings.length} mục`}
          icon={<HiTruck className="w-7 h-7 text-amber-400" />}
          color={expiryWarnings.length > 0 ? "text-amber-300" : "text-emerald-300"}
        />
      </div>

      {/* EXPIRY WARNINGS */}
      {expiryWarnings.length > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 space-y-2">
          <div className="font-semibold text-amber-300 flex items-center gap-2">
            <HiExclamationTriangle className="w-5 h-5" />
            Cảnh báo giấy tờ / bảo dưỡng / bằng lái sắp hoặc đã hết hạn
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
            {expiryWarnings.map((w, idx) => (
              <div
                key={idx}
                className={`p-2 rounded-lg border ${
                  w.expired
                    ? "bg-rose-500/15 border-rose-500/40 text-rose-200"
                    : "bg-slate-900/60 border-amber-500/30 text-amber-200"
                }`}
              >
                <b>{w.subject}</b> — {w.label}: {formatDateVN(w.date)}{" "}
                {w.expired ? "(ĐÃ HẾT HẠN)" : "(Sắp hết hạn)"}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* TODAY TRIPS */}
        <div className="xl:col-span-2 bg-slate-800/60 border border-slate-700 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-700 flex items-center justify-between">
            <h2 className="font-bold text-white">Chuyến đi hôm nay ({todayBookings.length})</h2>
            <Link to="/admin/bookings" className="text-xs text-sky-400 hover:underline">
              Mở quản lý Booking →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-900/70 text-slate-300 text-xs uppercase">
                <tr>
                  <th className="px-3 py-2 text-left">Mã</th>
                  <th className="px-3 py-2 text-left">Giờ / Khách</th>
                  <th className="px-3 py-2 text-left">Tuyến / Tài xế</th>
                  <th className="px-3 py-2 text-right">Tổng giá</th>
                  <th className="px-3 py-2 text-center">Trạng thái</th>
                  <th className="px-3 py-2 text-right">Thu tiền</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/60">
                {todayBookings.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500 italic">
                      Hôm nay chưa có chuyến nào.
                    </td>
                  </tr>
                ) : (
                  todayBookings.map((b) => {
                    const st = getBookingStatusMeta(b.status);
                    const pm = getPaymentStatusMeta(b.payment_status);
                    return (
                      <tr key={b.id} className="hover:bg-slate-700/30">
                        <td className="px-3 py-2 font-mono text-xs text-sky-300">{b.booking_code}</td>
                        <td className="px-3 py-2">
                          <div className="font-medium">{b.time || "--:--"} • {b.full_name}</div>
                          <div className="text-xs text-slate-400">{b.phone || "—"}</div>
                        </td>
                        <td className="px-3 py-2 text-xs">
                          <div>{b.custom_route || getRouteName(b.route)}</div>
                          <div className="text-blue-300">{getDriverName(b.driver_id)}</div>
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">{formatVND(b.total_price)}</td>
                        <td className="px-3 py-2 text-center space-y-1">
                          <div>
                            <span className={`px-2 py-0.5 text-[10px] rounded border ${st.className}`}>{st.label}</span>
                          </div>
                          <div>
                            <span className={`px-2 py-0.5 text-[10px] rounded border ${pm.className}`}>{pm.label}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            onClick={() => setPaymentBookingId(b.id)}
                            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-xs text-white"
                          >
                            Thu tiền
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* BY DRIVER TODAY */}
        <div className="bg-slate-800/60 border border-slate-700 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-700 font-bold text-white">
            Chuyến theo tài xế (Hôm nay)
          </div>
          <div className="p-4 space-y-3">
            {byDriverToday.length === 0 ? (
              <div className="text-slate-500 italic text-sm text-center py-6">Chưa có dữ liệu.</div>
            ) : (
              byDriverToday.map((d) => (
                <div
                  key={d.name}
                  className="p-3 rounded-lg bg-slate-900/70 border border-slate-700 flex items-center justify-between text-sm"
                >
                  <div>
                    <div className="font-semibold text-white">{d.name}</div>
                    <div className="text-xs text-slate-400">{d.count} chuyến • Tổng {formatVND(d.total)}</div>
                  </div>
                  <div className="text-right text-xs">
                    <div className={d.remaining > 0 ? "text-rose-400 font-semibold" : "text-emerald-400"}>
                      {d.remaining > 0 ? `Nợ ${formatVND(d.remaining)}` : "Đủ tiền"}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* UNPAID / PARTIAL LIST */}
      <div className="bg-slate-800/60 border border-slate-700 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-700 flex items-center justify-between">
          <h2 className="font-bold text-white">
            Chuyến chưa thu đủ (gần nhất, tối đa 100 chuyến)
          </h2>
          <Link to="/admin/reconciliation" className="text-xs text-sky-400 hover:underline">
            Xem báo cáo đối soát →
          </Link>
        </div>
        <div className="overflow-x-auto max-h-[360px] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-900/80 text-slate-300 text-xs uppercase sticky top-0">
              <tr>
                <th className="px-3 py-2 text-left">Mã Booking</th>
                <th className="px-3 py-2 text-left">Ngày</th>
                <th className="px-3 py-2 text-left">Khách hàng</th>
                <th className="px-3 py-2 text-right">Tổng giá</th>
                <th className="px-3 py-2 text-right">Đã thu</th>
                <th className="px-3 py-2 text-right">Còn nợ</th>
                <th className="px-3 py-2 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/60">
              {unpaidBookings.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 italic">
                    Tất cả chuyến đã thu đủ!
                  </td>
                </tr>
              ) : (
                unpaidBookings.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-700/30">
                    <td className="px-3 py-2 font-mono text-xs text-sky-300">{b.booking_code}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{formatDateVN(b.date)}</td>
                    <td className="px-3 py-2">
                      {b.full_name} <span className="text-xs text-slate-400">• {b.phone}</span>
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{formatVND(b.total_price)}</td>
                    <td className="px-3 py-2 text-right text-emerald-400 whitespace-nowrap">{formatVND(b.paid_amount)}</td>
                    <td className="px-3 py-2 text-right text-rose-400 font-semibold whitespace-nowrap">
                      {formatVND(b.remaining_amount ?? b.total_price)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        onClick={() => setPaymentBookingId(b.id)}
                        className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-xs text-white"
                      >
                        Thu tiền
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {paymentBookingId && (
        <BookingPaymentsModal
          bookingId={paymentBookingId}
          drivers={drivers}
          onClose={() => setPaymentBookingId(null)}
          onChanged={loadDashboard}
          showToast={showToast}
        />
      )}

      {toast && (
        <div
          className={`fixed top-5 right-5 px-4 py-2 rounded shadow-lg text-white z-[2000] ${
            toast.type === "success" ? "bg-emerald-600" : "bg-red-600"
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}

function KpiCard({ title, value, subtitle, icon, color }) {
  return (
    <div className="bg-slate-800/60 border border-slate-700 rounded-xl p-4 flex items-center justify-between">
      <div>
        <div className="text-xs text-slate-400 uppercase">{title}</div>
        <div className={`text-2xl font-bold mt-1 ${color}`}>{value}</div>
        {subtitle && <div className="text-xs text-slate-400 mt-0.5">{subtitle}</div>}
      </div>
      <div className="p-3 bg-slate-900/60 rounded-xl">{icon}</div>
    </div>
  );
}
