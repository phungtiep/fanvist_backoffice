// src/pages/DashboardToday.jsx
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase.js";
import BookingPaymentsModal from "../components/BookingPaymentsModal.jsx";
import {
  formatVND,
  formatDateVN,
  formatTime24h,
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
  HiCheckCircle,
} from "react-icons/hi2";

function addDaysStr(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return formatLocalDate(dt);
}

function diffDaysFromToday(dateStr, todayStr) {
  const [y1, m1, d1] = dateStr.split("-").map(Number);
  const [y2, m2, d2] = todayStr.split("-").map(Number);
  const a = new Date(y1, m1 - 1, d1);
  const b = new Date(y2, m2 - 1, d2);
  return Math.floor((b - a) / (1000 * 60 * 60 * 24));
}

export default function DashboardToday() {
  const today = formatLocalDate(new Date());
  const tomorrow = addDaysStr(today, 1);

  const [loading, setLoading] = useState(true);
  const [todayBookings, setTodayBookings] = useState([]);
  const [unpaidBookings, setUnpaidBookings] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [todayPaidTotal, setTodayPaidTotal] = useState(0);
  const [paymentBookingId, setPaymentBookingId] = useState(null);
  const [toast, setToast] = useState(null);

  // 4 cảnh báo vận hành
  const [alerts, setAlerts] = useState({
    unassignedTodayTmr: [],
    completedUnpaid: [],
    driversHoldingCash: [],
    zeroPriceUpcoming: [],
  });

  function showToast(message, type = "success") {
    setToast({ message, type });
    setTimeout(() => setToast(null), 2500);
  }

  const loadDashboard = useCallback(async () => {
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
        { data: dUnassigned },
        { data: dCompletedUnpaid },
        { data: dZeroUpcoming },
        { data: dDriverCashPayments },
        { data: dDailyRecs },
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
        supabase
          .from("drivers")
          .select("id, full_name, phone, license_expiry, is_active")
          .order("full_name"),
        supabase.from("vehicles").select("*").order("plate_number"),
        supabase.from("routes").select("code, name"),
        // Alert 1: hôm nay hoặc ngày mai chưa gán TX, chưa hủy
        supabase
          .from("bookings")
          .select("id, booking_code, date, time, route, custom_route, full_name")
          .in("date", [today, tomorrow])
          .is("driver_id", null)
          .neq("status", "cancelled")
          .order("date", { ascending: true })
          .order("time", { ascending: true }),
        // Alert 2: hoàn thành nhưng còn nợ > 0
        supabase
          .from("bookings")
          .select("id, booking_code, date, full_name, total_price, paid_amount, remaining_amount")
          .eq("status", "completed")
          .gt("remaining_amount", 0),
        // Alert 4: giá 0đ hoặc null sắp tới (date >= hôm nay, chưa hủy)
        supabase
          .from("bookings")
          .select("id, booking_code, date, time, full_name")
          .gte("date", today)
          .neq("status", "cancelled")
          .or("total_price.is.null,total_price.eq.0")
          .order("date", { ascending: true }),
        // Alert 3: tiền mặt tài xế đã thu chưa bị xóa mềm
        supabase
          .from("booking_payments")
          .select("collected_by_driver_id, collector_name, amount, payment_type, paid_at")
          .eq("is_deleted", false)
          .eq("collector_type", "driver")
          .eq("method", "cash"),
        // Danh sách đã chốt tiền cuối ngày
        supabase
          .from("driver_daily_reconciliations")
          .select("reconciliation_date, driver_id"),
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

      // Tính Alert 3: các khoản tiền mặt tài xế thu chưa chốt cuối ngày và quá 1 ngày (> 1 ngày)
      const closedKeys = new Set(
        (dDailyRecs || []).map((r) => `${r.reconciliation_date}|${r.driver_id}`)
      );

      const driverHoldingMap = new Map();
      (dDriverCashPayments || []).forEach((p) => {
        if (!p.collected_by_driver_id || !p.paid_at) return;
        const payDate = formatLocalDate(new Date(p.paid_at));
        const ageDays = diffDaysFromToday(payDate, today);
        if (ageDays <= 1) return; // chưa quá 1 ngày
        if (closedKeys.has(`${payDate}|${p.collected_by_driver_id}`)) return; // đã chốt

        const id = p.collected_by_driver_id;
        const drvObj = (dDrivers || []).find((d) => d.id === id);
        if (!driverHoldingMap.has(id)) {
          driverHoldingMap.set(id, {
            driver_id: id,
            driver_name: drvObj?.full_name || p.collector_name || "Tài xế",
            amount: 0,
            oldest_date: payDate,
            max_days: ageDays,
          });
        }
        const entry = driverHoldingMap.get(id);
        const signed =
          p.payment_type === "refund" ? -Number(p.amount || 0) : Number(p.amount || 0);
        entry.amount += signed;
        if (payDate < entry.oldest_date) {
          entry.oldest_date = payDate;
          entry.max_days = ageDays;
        }
      });

      const driversHoldingCash = Array.from(driverHoldingMap.values())
        .filter((x) => x.amount > 0)
        .sort((a, b) => b.max_days - a.max_days);

      setAlerts({
        unassignedTodayTmr: dUnassigned || [],
        completedUnpaid: dCompletedUnpaid || [],
        driversHoldingCash,
        zeroPriceUpcoming: dZeroUpcoming || [],
      });
    } catch (err) {
      console.error("Dashboard load error:", err);
      showToast("Không tải được dữ liệu tổng quan!", "error");
    } finally {
      setLoading(false);
    }
  }, [today, tomorrow]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const getRouteName = (code) => routes.find((r) => r.code === code)?.name || code;
  const getDriverName = (id) => drivers.find((d) => d.id === id)?.full_name || "Chưa phân công";

  const totalDebt = useMemo(
    () =>
      unpaidBookings.reduce(
        (s, b) => s + Math.max(Number(b.remaining_amount ?? b.total_price ?? 0), 0),
        0
      ),
    [unpaidBookings]
  );

  const completedUnpaidSum = useMemo(
    () =>
      alerts.completedUnpaid.reduce(
        (s, b) => s + Math.max(Number(b.remaining_amount ?? 0), 0),
        0
      ),
    [alerts.completedUnpaid]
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

  const nearestUnassigned = alerts.unassignedTodayTmr[0] || null;
  const totalHoldingDrivers = alerts.driversHoldingCash.length;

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

      {/* KHỐI "VIỆC CẦN XỬ LÝ" — 4 CẢNH BÁO VẬN HÀNH */}
      <div className="bg-slate-800/60 border border-slate-700 rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <HiExclamationTriangle className="w-5 h-5 text-amber-400" />
            Việc cần xử lý
          </h2>
          <span className="text-xs text-slate-400">Bấm vào từng mục để mở danh sách lọc sẵn</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {/* Alert 1: Chuyến hôm nay & ngày mai chưa gán TX */}
          <AlertCard
            loading={loading}
            count={alerts.unassignedTodayTmr.length}
            title="Hôm nay & ngày mai chưa gán tài xế"
            to={`/admin/bookings?view=list&from=${today}&to=${tomorrow}&driver=__unassigned__&status=__not_cancelled__`}
            detail={
              nearestUnassigned
                ? `Gần nhất: ${formatDateVN(nearestUnassigned.date)} ${formatTime24h(
                    nearestUnassigned.time
                  )} • ${nearestUnassigned.custom_route || getRouteName(nearestUnassigned.route)}`
                : "Không có chuyến nào thiếu tài xế"
            }
          />

          {/* Alert 2: Chuyến đã xong chưa thu đủ */}
          <AlertCard
            loading={loading}
            count={alerts.completedUnpaid.length}
            title="Chuyến đã xong chưa thu đủ"
            to="/admin/bookings?view=list&from=&to=&status=completed&payment=__owing__"
            detail={
              alerts.completedUnpaid.length > 0
                ? `Tổng còn nợ: ${formatVND(completedUnpaidSum)}`
                : "Tất cả chuyến hoàn thành đã thu đủ"
            }
          />

          {/* Alert 3: Tài xế giữ tiền mặt chưa nộp quá 1 ngày */}
          {loading ? (
            <div className="rounded-xl p-3.5 border bg-slate-900/60 border-slate-700 space-y-1">
              <div className="text-xs text-slate-400">Tài xế giữ tiền mặt (&gt;1 ngày)</div>
              <div className="text-2xl font-bold text-slate-400">—</div>
              <div className="text-[11px] text-slate-500">Đang kiểm tra...</div>
            </div>
          ) : totalHoldingDrivers === 0 ? (
            <Link
              to="/admin/reconciliation?tab=closeout"
              className="rounded-xl p-3.5 border bg-emerald-500/10 border-emerald-500/30 hover:bg-emerald-500/15 transition block space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-emerald-200">
                  Tài xế giữ tiền mặt (&gt;1 ngày)
                </span>
                <span className="px-2 py-0.5 text-[10px] rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 inline-flex items-center gap-1">
                  <HiCheckCircle className="w-3.5 h-3.5" /> Ổn
                </span>
              </div>
              <div className="text-2xl font-bold text-emerald-300">0</div>
              <div className="text-[11px] text-emerald-200/80">
                Không có tài xế giữ tiền quá 1 ngày
              </div>
            </Link>
          ) : (
            <div className="rounded-xl p-3.5 border bg-rose-500/10 border-rose-500/30 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-rose-200">
                  Tài xế giữ tiền mặt (&gt;1 ngày)
                </span>
                <span className="text-lg font-bold text-rose-300">{totalHoldingDrivers}</span>
              </div>
              <div className="space-y-1 max-h-24 overflow-y-auto">
                {alerts.driversHoldingCash.map((d) => (
                  <Link
                    key={d.driver_id}
                    to={`/admin/reconciliation?tab=closeout&date=${d.oldest_date}`}
                    className="block p-1.5 rounded bg-slate-900/70 hover:bg-slate-800 text-[11px] text-rose-100 transition"
                  >
                    <b>{d.driver_name}</b>: {formatVND(d.amount)} • {d.max_days} ngày
                    <span className="text-slate-400"> ({formatDateVN(d.oldest_date)})</span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Alert 4: Booking giá 0đ sắp tới */}
          <AlertCard
            loading={loading}
            count={alerts.zeroPriceUpcoming.length}
            title="Booking giá 0đ sắp tới"
            to={`/admin/bookings?view=list&from=${today}&to=&status=__not_cancelled__&zero=1`}
            detail={
              alerts.zeroPriceUpcoming.length > 0
                ? `Từ ${formatDateVN(today)} trở đi, chưa nhập giá`
                : "Không có chuyến sắp tới giá 0đ"
            }
          />
        </div>
      </div>

      {/* KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="Chuyến hôm nay"
          value={loading ? "—" : `${todayBookings.length} chuyến`}
          icon={<HiCalendarDays className="w-7 h-7 text-sky-400" />}
          color="text-sky-300"
        />
        <KpiCard
          title="Doanh thu đã thu hôm nay"
          value={loading ? "—" : formatVND(todayPaidTotal)}
          icon={<HiBanknotes className="w-7 h-7 text-emerald-400" />}
          color="text-emerald-400"
        />
        <KpiCard
          title="Công nợ còn phải thu"
          value={loading ? "—" : formatVND(totalDebt)}
          subtitle={loading ? "Đang tải..." : `${unpaidBookings.length} chuyến chưa thu đủ`}
          icon={<HiExclamationTriangle className="w-7 h-7 text-rose-400" />}
          color="text-rose-400"
        />
        <KpiCard
          title="Cảnh báo hết hạn (≤30 ngày)"
          value={loading ? "—" : `${expiryWarnings.length} mục`}
          icon={<HiTruck className="w-7 h-7 text-amber-400" />}
          color={
            loading
              ? "text-slate-400"
              : expiryWarnings.length > 0
                ? "text-amber-300"
                : "text-emerald-300"
          }
        />
      </div>

      {/* EXPIRY WARNINGS */}
      {!loading && expiryWarnings.length > 0 && (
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
            <h2 className="font-bold text-white">
              Chuyến đi hôm nay ({loading ? "—" : todayBookings.length})
            </h2>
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
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      Đang tải...
                    </td>
                  </tr>
                ) : todayBookings.length === 0 ? (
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
                        <td className="px-3 py-2 font-mono text-xs text-sky-300">
                          {b.booking_code}
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-medium">
                            {formatTime24h(b.time)} • {b.full_name}
                          </div>
                          <div className="text-xs text-slate-400">{b.phone || "—"}</div>
                        </td>
                        <td className="px-3 py-2 text-xs">
                          <div>{b.custom_route || getRouteName(b.route)}</div>
                          <div className="text-blue-300">{getDriverName(b.driver_id)}</div>
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {formatVND(b.total_price)}
                        </td>
                        <td className="px-3 py-2 text-center space-y-1">
                          <div>
                            <span className={`px-2 py-0.5 text-[10px] rounded border ${st.className}`}>
                              {st.label}
                            </span>
                          </div>
                          <div>
                            <span className={`px-2 py-0.5 text-[10px] rounded border ${pm.className}`}>
                              {pm.label}
                            </span>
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
            {loading ? (
              <div className="text-slate-400 text-sm text-center py-6">Đang tải...</div>
            ) : byDriverToday.length === 0 ? (
              <div className="text-slate-500 italic text-sm text-center py-6">
                Chưa có dữ liệu.
              </div>
            ) : (
              byDriverToday.map((d) => (
                <div
                  key={d.name}
                  className="p-3 rounded-lg bg-slate-900/70 border border-slate-700 flex items-center justify-between text-sm"
                >
                  <div>
                    <div className="font-semibold text-white">{d.name}</div>
                    <div className="text-xs text-slate-400">
                      {d.count} chuyến • Tổng {formatVND(d.total)}
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    <div
                      className={
                        d.remaining > 0 ? "text-rose-400 font-semibold" : "text-emerald-400"
                      }
                    >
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
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Đang tải...
                  </td>
                </tr>
              ) : unpaidBookings.length === 0 ? (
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
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {formatVND(b.total_price)}
                    </td>
                    <td className="px-3 py-2 text-right text-emerald-400 whitespace-nowrap">
                      {formatVND(b.paid_amount)}
                    </td>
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

function AlertCard({ loading, count, title, detail, to }) {
  if (loading) {
    return (
      <div className="rounded-xl p-3.5 border bg-slate-900/60 border-slate-700 space-y-1">
        <div className="text-xs text-slate-400">{title}</div>
        <div className="text-2xl font-bold text-slate-400">—</div>
        <div className="text-[11px] text-slate-500">Đang kiểm tra...</div>
      </div>
    );
  }

  const ok = count === 0;
  return (
    <Link
      to={to}
      className={`rounded-xl p-3.5 border transition block space-y-1 ${
        ok
          ? "bg-emerald-500/10 border-emerald-500/30 hover:bg-emerald-500/15"
          : "bg-rose-500/10 border-rose-500/30 hover:bg-rose-500/20"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs font-medium ${ok ? "text-emerald-200" : "text-rose-200"}`}>
          {title}
        </span>
        {ok && (
          <span className="px-2 py-0.5 text-[10px] rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 inline-flex items-center gap-1 shrink-0">
            <HiCheckCircle className="w-3.5 h-3.5" /> Ổn
          </span>
        )}
      </div>
      <div className={`text-2xl font-bold ${ok ? "text-emerald-300" : "text-rose-300"}`}>
        {count}
      </div>
      <div className={`text-[11px] truncate ${ok ? "text-emerald-200/80" : "text-rose-200/90"}`} title={detail}>
        {detail}
      </div>
    </Link>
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
