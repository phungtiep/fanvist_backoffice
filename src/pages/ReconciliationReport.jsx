// src/pages/ReconciliationReport.jsx
import { useEffect, useMemo, useState, useContext } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "../lib/supabase.js";
import { AuthContext } from "../context/AuthProvider.jsx";
import BookingPaymentsModal from "../components/BookingPaymentsModal.jsx";
import DailyCashCloseSection from "../components/DailyCashCloseSection.jsx";
import { HiArrowPath, HiCheckCircle, HiLockClosed } from "react-icons/hi2";
import {
  formatVND,
  formatDateVN,
  formatDateTimeVN,
  formatLocalDate,
  getPaymentStatusMeta,
  PAYMENT_METHOD_LABELS,
  PAYMENT_TYPE_LABELS,
} from "../utils/formatters.js";

export default function ReconciliationReport() {
  const { user } = useContext(AuthContext);
  const actorName = user?.email || "admin";
  const [searchParams] = useSearchParams();
  const initialTab = searchParams.get("tab");
  const initialCloseDate = searchParams.get("date") || "";

  const now = new Date();
  const [fromDate, setFromDate] = useState(
    formatLocalDate(new Date(now.getFullYear(), now.getMonth(), 1))
  );
  const [toDate, setToDate] = useState(
    formatLocalDate(new Date(now.getFullYear(), now.getMonth() + 1, 0))
  );
  const [driverFilter, setDriverFilter] = useState("");
  const [payStatusFilter, setPayStatusFilter] = useState("");
  const [activeTab, setActiveTab] = useState(
    initialTab && ["daily", "collector", "bookings", "closeout"].includes(initialTab)
      ? initialTab
      : "daily"
  );

  const [drivers, setDrivers] = useState([]);
  const [rows, setRows] = useState([]);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [paymentModalBookingId, setPaymentModalBookingId] = useState(null);
  const [toast, setToast] = useState(null);

  function showToast(message, type = "success") {
    setToast({ message, type });
    setTimeout(() => setToast(null), 2500);
  }

  async function loadDrivers() {
    const { data } = await supabase.from("drivers").select("id, full_name, phone").order("full_name");
    setDrivers(data || []);
  }

  async function loadData() {
    setLoading(true);
    try {
      let qBookings = supabase
        .from("v_booking_reconciliation")
        .select("*")
        .gte("date", fromDate)
        .lte("date", toDate)
        .order("date", { ascending: false });

      if (driverFilter) {
        qBookings = qBookings.eq("driver_id", driverFilter);
      }
      if (payStatusFilter) {
        qBookings = qBookings.eq("payment_status", payStatusFilter);
      }

      const startIso = new Date(`${fromDate}T00:00:00`).toISOString();
      const endIso = new Date(`${toDate}T23:59:59.999`).toISOString();

      let qPayments = supabase
        .from("booking_payments")
        .select(`
          *,
          booking:bookings (id, booking_code, date, full_name, is_locked)
        `)
        .eq("is_deleted", false)
        .gte("paid_at", startIso)
        .lte("paid_at", endIso)
        .order("paid_at", { ascending: false });

      if (driverFilter) {
        qPayments = qPayments.eq("collected_by_driver_id", driverFilter);
      }

      const [{ data: bRows, error: e1 }, { data: pRows, error: e2 }] = await Promise.all([
        qBookings,
        qPayments,
      ]);

      if (e1) throw e1;
      if (e2) throw e2;

      setRows(bRows || []);
      setPayments(pRows || []);
    } catch (err) {
      console.error("Load reconciliation error:", err);
      showToast(err.message || "Không tải được báo cáo đối soát!", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDrivers();
  }, []);

  useEffect(() => {
    loadData();
  }, [fromDate, toDate, driverFilter, payStatusFilter]);

  // ======= KPIs =======
  const summary = useMemo(() => {
    const receivable = rows.reduce((s, r) => s + Number(r.total_price || 0), 0);
    const collected = rows.reduce((s, r) => s + Number(r.paid_amount || 0), 0);
    const remaining = receivable - collected;
    const driverHolding = rows.reduce((s, r) => s + Number(r.driver_holding || 0), 0);
    return { receivable, collected, remaining, driverHolding };
  }, [rows]);

  // ======= GROUP BY DAY =======
  const byDay = useMemo(() => {
    const map = new Map();
    rows.forEach((r) => {
      const key = r.date || "Không rõ";
      if (!map.has(key)) {
        map.set(key, {
          date: key,
          count: 0,
          receivable: 0,
          collected: 0,
          remaining: 0,
          driverHolding: 0,
        });
      }
      const item = map.get(key);
      item.count += 1;
      item.receivable += Number(r.total_price || 0);
      item.collected += Number(r.paid_amount || 0);
      item.remaining += Number(r.remaining_amount || 0);
      item.driverHolding += Number(r.driver_holding || 0);
    });
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [rows]);

  // ======= GROUP BY COLLECTOR / DRIVER =======
  const byCollector = useMemo(() => {
    const map = new Map();
    payments.forEach((p) => {
      const key =
        p.collector_type === "driver"
          ? `driver:${p.collected_by_driver_id}`
          : `office:${p.collector_name || "Văn phòng"}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          collectorType: p.collector_type,
          name: p.collector_name || (p.collector_type === "driver" ? "Tài xế" : "Văn phòng"),
          count: 0,
          totalCollected: 0,
          reconciledAmount: 0,
          holdingAmount: 0,
          unreconciledIds: [],
          payments: [],
        });
      }
      const item = map.get(key);
      const signed = p.payment_type === "refund" ? -Number(p.amount) : Number(p.amount);
      item.count += 1;
      item.totalCollected += signed;
      if (p.reconciled) {
        item.reconciledAmount += signed;
      } else {
        item.holdingAmount += signed;
        if (!p.booking?.is_locked) item.unreconciledIds.push(p.id);
      }
      item.payments.push(p);
    });
    return Array.from(map.values()).sort((a, b) => b.holdingAmount - a.holdingAmount);
  }, [payments]);

  async function handleBatchReconcile(paymentIds) {
    if (!paymentIds.length) return;
    if (!confirm(`Xác nhận đã thu/đối soát ${paymentIds.length} khoản thu này?`)) return;

    setProcessing(true);
    try {
      const { error } = await supabase.rpc("reconcile_booking_payments", {
        p_payment_ids: paymentIds,
        p_reconciled: true,
        p_actor_name: actorName,
      });
      if (error) throw error;
      showToast(`Đã đối soát ${paymentIds.length} khoản thu!`);
      loadData();
    } catch (err) {
      showToast(err.message || "Đối soát thất bại!", "error");
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="p-6 text-slate-200 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Đối soát thu tiền</h1>
          <p className="text-sm text-slate-400">
            Theo dõi phải thu, đã thu, còn thiếu và số tiền tài xế đang giữ
          </p>
        </div>
        <button
          onClick={loadData}
          className="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-lg text-sm flex items-center gap-2"
        >
          <HiArrowPath className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          Làm mới
        </button>
      </div>

      {/* FILTERS */}
      <div className="bg-slate-800/60 border border-slate-700 rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-sm">
        <div>
          <label className="text-xs text-slate-400 block mb-1">Từ ngày</label>
          <input
            type="date"
            className="w-full p-2 rounded bg-slate-900 border border-slate-700"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
        </div>
        <div>
          <label className="text-xs text-slate-400 block mb-1">Đến ngày</label>
          <input
            type="date"
            className="w-full p-2 rounded bg-slate-900 border border-slate-700"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
        </div>
        <div>
          <label className="text-xs text-slate-400 block mb-1">Tài xế</label>
          <select
            className="w-full p-2 rounded bg-slate-900 border border-slate-700"
            value={driverFilter}
            onChange={(e) => setDriverFilter(e.target.value)}
          >
            <option value="">Tất cả tài xế</option>
            {drivers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.full_name} • {d.phone}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-xs text-slate-400 block mb-1">Trạng thái thu</label>
          <select
            className="w-full p-2 rounded bg-slate-900 border border-slate-700"
            value={payStatusFilter}
            onChange={(e) => setPayStatusFilter(e.target.value)}
          >
            <option value="">Tất cả</option>
            <option value="unpaid">Chưa thu</option>
            <option value="partial">Thu một phần</option>
            <option value="paid">Đã thu đủ</option>
            <option value="overpaid">Thu dư</option>
          </select>
        </div>
      </div>

      {/* KPI SUMMARY */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Tổng phải thu" value={formatVND(summary.receivable)} color="text-white" />
        <KpiCard label="Tổng đã thu" value={formatVND(summary.collected)} color="text-emerald-400" />
        <KpiCard
          label="Còn thiếu"
          value={formatVND(summary.remaining)}
          color={summary.remaining > 0 ? "text-rose-400" : "text-emerald-300"}
        />
        <KpiCard
          label="Tài xế đang giữ (chưa đối soát)"
          value={formatVND(summary.driverHolding)}
          color={summary.driverHolding > 0 ? "text-amber-300" : "text-slate-400"}
        />
      </div>

      {/* TABS */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: "daily", label: `Theo ngày (${byDay.length})` },
          { id: "collector", label: `Theo người thu / Tài xế (${byCollector.length})` },
          { id: "bookings", label: `Chi tiết từng booking (${rows.length})` },
          { id: "closeout", label: "Chốt tiền cuối ngày" },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${
              activeTab === t.id
                ? "bg-blue-600 text-white"
                : "bg-slate-800 text-slate-300 hover:bg-slate-700"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: DAILY */}
      {activeTab === "daily" && (
        <div className="bg-slate-800/60 border border-slate-700 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-900/70 text-slate-300 text-xs uppercase">
              <tr>
                <th className="px-4 py-3 text-left">Ngày</th>
                <th className="px-4 py-3 text-right">Số chuyến</th>
                <th className="px-4 py-3 text-right">Phải thu</th>
                <th className="px-4 py-3 text-right text-emerald-300">Đã thu</th>
                <th className="px-4 py-3 text-right text-rose-300">Còn thiếu</th>
                <th className="px-4 py-3 text-right text-amber-300">Tài xế đang giữ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/60">
              {byDay.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500 italic">
                    Không có dữ liệu trong khoảng ngày này.
                  </td>
                </tr>
              ) : (
                byDay.map((d) => (
                  <tr key={d.date} className="hover:bg-slate-700/30">
                    <td className="px-4 py-3 font-medium">{formatDateVN(d.date)}</td>
                    <td className="px-4 py-3 text-right">{d.count}</td>
                    <td className="px-4 py-3 text-right">{formatVND(d.receivable)}</td>
                    <td className="px-4 py-3 text-right text-emerald-400">{formatVND(d.collected)}</td>
                    <td className="px-4 py-3 text-right text-rose-400">{formatVND(d.remaining)}</td>
                    <td className="px-4 py-3 text-right text-amber-300 font-semibold">
                      {formatVND(d.driverHolding)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: BY COLLECTOR / DRIVER */}
      {activeTab === "collector" && (
        <div className="space-y-4">
          {byCollector.length === 0 ? (
            <div className="bg-slate-800/60 border border-slate-700 rounded-xl py-8 text-center text-slate-500 italic">
              Chưa phát sinh khoản thu nào trong khoảng ngày này.
            </div>
          ) : (
            byCollector.map((c) => (
              <div
                key={c.key}
                className="bg-slate-800/60 border border-slate-700 rounded-xl overflow-hidden"
              >
                <div className="p-4 flex flex-wrap items-center justify-between gap-3 bg-slate-900/60 border-b border-slate-700">
                  <div>
                    <div className="font-bold text-white text-base">
                      {c.name}{" "}
                      <span className="text-xs font-normal text-slate-400">
                        ({c.collectorType === "driver" ? "Tài xế" : "Văn phòng"} • {c.count} lần thu)
                      </span>
                    </div>
                    <div className="text-xs text-slate-300 mt-1 flex flex-wrap gap-4">
                      <span>
                        Đã thu: <b className="text-emerald-400">{formatVND(c.totalCollected)}</b>
                      </span>
                      <span>
                        Đã đối soát: <b className="text-sky-300">{formatVND(c.reconciledAmount)}</b>
                      </span>
                      <span>
                        {c.collectorType === "driver" ? "Đang giữ chưa nộp" : "Chưa đối soát"}:{" "}
                        <b className="text-amber-300">{formatVND(c.holdingAmount)}</b>
                      </span>
                    </div>
                  </div>

                  {c.unreconciledIds.length > 0 && (
                    <button
                      disabled={processing}
                      onClick={() => handleBatchReconcile(c.unreconciledIds)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-1 disabled:opacity-50"
                    >
                      <HiCheckCircle className="w-4 h-4" />
                      Xác nhận đối soát ({c.unreconciledIds.length})
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-900/40 text-slate-400 uppercase">
                      <tr>
                        <th className="px-3 py-2 text-left">Mã Booking</th>
                        <th className="px-3 py-2 text-left">Ngày thu</th>
                        <th className="px-3 py-2 text-left">Loại / Hình thức</th>
                        <th className="px-3 py-2 text-right">Số tiền</th>
                        <th className="px-3 py-2 text-center">Trạng thái</th>
                        <th className="px-3 py-2 text-right">Chi tiết</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {c.payments.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-700/20">
                          <td className="px-3 py-2 font-mono text-sky-300">
                            {p.booking?.booking_code || "—"}
                          </td>
                          <td className="px-3 py-2">{formatDateTimeVN(p.paid_at)}</td>
                          <td className="px-3 py-2">
                            {PAYMENT_TYPE_LABELS[p.payment_type]} • {PAYMENT_METHOD_LABELS[p.method]}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold text-emerald-400">
                            {p.payment_type === "refund" ? "-" : ""}
                            {formatVND(p.amount)}
                          </td>
                          <td className="px-3 py-2 text-center">
                            {p.reconciled ? (
                              <span className="text-emerald-400">Đã đối soát</span>
                            ) : (
                              <span className="text-amber-300">Chưa đối soát</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              onClick={() => setPaymentModalBookingId(p.booking_id)}
                              className="text-sky-400 hover:underline"
                            >
                              Mở booking
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: BOOKINGS DETAIL */}
      {activeTab === "bookings" && (
        <div className="bg-slate-800/60 border border-slate-700 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-900/70 text-slate-300 text-xs uppercase">
              <tr>
                <th className="px-3 py-3 text-left">Mã Booking</th>
                <th className="px-3 py-3 text-left">Ngày / Khách</th>
                <th className="px-3 py-3 text-left">Tài xế</th>
                <th className="px-3 py-3 text-right">Phải thu</th>
                <th className="px-3 py-3 text-right">Đã thu</th>
                <th className="px-3 py-3 text-right">Còn nợ</th>
                <th className="px-3 py-3 text-right">TX đang giữ</th>
                <th className="px-3 py-3 text-center">Trạng thái</th>
                <th className="px-3 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/60">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500 italic">
                    Không có booking nào trong khoảng ngày này.
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const badge = getPaymentStatusMeta(r.payment_status);
                  return (
                    <tr key={r.booking_id} className="hover:bg-slate-700/30">
                      <td className="px-3 py-2 font-mono text-xs text-sky-300 whitespace-nowrap">
                        {r.booking_code}
                        {r.is_locked && (
                          <HiLockClosed className="inline ml-1 w-3.5 h-3.5 text-amber-300" title="Đã khóa" />
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium">{r.full_name}</div>
                        <div className="text-xs text-slate-400">
                          {formatDateVN(r.date)} • {r.phone || "—"}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-xs">{r.driver_name || "—"}</td>
                      <td className="px-3 py-2 text-right">{formatVND(r.total_price)}</td>
                      <td className="px-3 py-2 text-right text-emerald-400">
                        {formatVND(r.paid_amount)}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-semibold ${
                          r.remaining_amount > 0 ? "text-rose-400" : "text-slate-300"
                        }`}
                      >
                        {formatVND(r.remaining_amount)}
                      </td>
                      <td className="px-3 py-2 text-right text-amber-300">
                        {formatVND(r.driver_holding)}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <span className={`px-2 py-0.5 text-xs rounded border ${badge.className}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          onClick={() => setPaymentModalBookingId(r.booking_id)}
                          className="px-2.5 py-1 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white"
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
      )}

      {/* TAB 4: DAILY CASH CLOSE-OUT */}
      {activeTab === "closeout" && (
        <DailyCashCloseSection
          drivers={drivers}
          actorName={actorName}
          initialDate={initialCloseDate}
          showToast={showToast}
        />
      )}

      {paymentModalBookingId && (
        <BookingPaymentsModal
          bookingId={paymentModalBookingId}
          drivers={drivers}
          onClose={() => setPaymentModalBookingId(null)}
          onChanged={loadData}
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

function KpiCard({ label, value, color }) {
  return (
    <div className="bg-slate-800/60 border border-slate-700 rounded-xl p-4">
      <div className="text-xs text-slate-400 uppercase">{label}</div>
      <div className={`text-2xl font-bold mt-1 ${color}`}>{value}</div>
    </div>
  );
}
