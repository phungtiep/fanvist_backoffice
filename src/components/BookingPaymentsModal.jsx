// src/components/BookingPaymentsModal.jsx
import { useEffect, useState, useContext } from "react";
import { supabase } from "../lib/supabase.js";
import { AuthContext } from "../context/AuthProvider.jsx";
import {
  HiXMark,
  HiPlus,
  HiPencil,
  HiTrash,
  HiLockClosed,
  HiLockOpen,
  HiCheckCircle,
  HiClock,
  HiPhoto,
} from "react-icons/hi2";
import {
  formatVND,
  formatDateTimeVN,
  toLocalDateTimeInput,
  getPaymentStatusMeta,
  PAYMENT_METHOD_LABELS,
  PAYMENT_TYPE_LABELS,
  COLLECTOR_TYPE_LABELS,
  AUDIT_ACTION_LABELS,
} from "../utils/formatters.js";

const EMPTY_FORM = {
  id: null,
  payment_type: "payment",
  paid_at: "",
  amount: "",
  method: "cash",
  collector_type: "office",
  collected_by_driver_id: "",
  collector_name: "Văn phòng",
  note: "",
  receipt_url: "",
};

export default function BookingPaymentsModal({
  bookingId,
  drivers = [],
  onClose,
  onChanged,
  showToast,
}) {
  const { user } = useContext(AuthContext);
  const actorName = user?.email || "admin";

  const [booking, setBooking] = useState(null);
  const [payments, setPayments] = useState([]);
  const [logs, setLogs] = useState([]);
  const [tab, setTab] = useState("payments"); // 'payments' | 'logs'

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_FORM, paid_at: toLocalDateTimeInput() });
  const [previewUrl, setPreviewUrl] = useState(null);

  async function loadAll() {
    setLoading(true);
    try {
      const [{ data: b, error: e1 }, { data: p, error: e2 }, { data: l, error: e3 }] =
        await Promise.all([
          supabase.from("bookings").select("*").eq("id", bookingId).single(),
          supabase
            .from("booking_payments")
            .select("*")
            .eq("booking_id", bookingId)
            .eq("is_deleted", false)
            .order("paid_at", { ascending: false }),
          supabase
            .from("booking_payment_logs")
            .select("*")
            .eq("booking_id", bookingId)
            .order("created_at", { ascending: false }),
        ]);

      if (e1) throw e1;
      if (e2) throw e2;
      if (e3) throw e3;

      setBooking(b);
      setPayments(p || []);
      setLogs(l || []);
    } catch (err) {
      console.error("Load booking payments error:", err);
      showToast?.(err.message || "Không tải được dữ liệu thu tiền!", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (bookingId) loadAll();
  }, [bookingId]);

  const isLocked = Boolean(booking?.is_locked);
  const payBadge = getPaymentStatusMeta(booking?.payment_status || "unpaid");

  function openAddForm() {
    const defaultDriverId = booking?.driver_id || "";
    const defaultDriver = drivers.find((d) => d.id === defaultDriverId);
    const remaining = Number(booking?.remaining_amount || 0);

    setForm({
      ...EMPTY_FORM,
      payment_type: (booking?.paid_amount || 0) === 0 ? "payment" : "payment",
      paid_at: toLocalDateTimeInput(),
      amount: remaining > 0 ? String(remaining) : "",
      collector_type: defaultDriver ? "driver" : "office",
      collected_by_driver_id: defaultDriver ? defaultDriver.id : "",
      collector_name: defaultDriver ? defaultDriver.full_name : "Văn phòng",
    });
    setShowForm(true);
  }

  function openEditForm(p) {
    setForm({
      id: p.id,
      payment_type: p.payment_type || "payment",
      paid_at: toLocalDateTimeInput(p.paid_at),
      amount: String(p.amount || ""),
      method: p.method || "cash",
      collector_type: p.collector_type || "office",
      collected_by_driver_id: p.collected_by_driver_id || "",
      collector_name: p.collector_name || "Văn phòng",
      note: p.note || "",
      receipt_url: p.receipt_url || "",
    });
    setShowForm(true);
  }

  async function handleUploadReceipt(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      return showToast?.("Ảnh biên lai tối đa 5MB!", "error");
    }

    setUploading(true);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const filePath = `admin/${bookingId}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage
        .from("payment-receipts")
        .upload(filePath, file, { contentType: file.type, upsert: false });

      if (error) throw error;

      const { data } = supabase.storage.from("payment-receipts").getPublicUrl(filePath);
      setForm((prev) => ({ ...prev, receipt_url: data?.publicUrl || "" }));
      showToast?.("Đã tải ảnh biên lai!");
    } catch (err) {
      console.error("Upload receipt error:", err);
      showToast?.(`Tải ảnh thất bại: ${err.message}`, "error");
    } finally {
      setUploading(false);
    }
  }

  async function handleSavePayment(e) {
    e.preventDefault();
    const numericAmount = Math.round(Number(form.amount));
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return showToast?.("Số tiền phải lớn hơn 0!", "error");
    }

    if (form.collector_type === "driver" && !form.collected_by_driver_id) {
      return showToast?.("Vui lòng chọn tên tài xế thu tiền!", "error");
    }

    const driverObj = drivers.find((d) => d.id === form.collected_by_driver_id);
    const collectorName =
      form.collector_type === "driver"
        ? driverObj?.full_name || "Tài xế"
        : (form.collector_name || "Văn phòng").trim();

    const payload = {
      booking_id: bookingId,
      payment_type: form.payment_type,
      paid_at: form.paid_at ? new Date(form.paid_at).toISOString() : new Date().toISOString(),
      amount: numericAmount,
      method: form.method,
      collector_type: form.collector_type,
      collected_by_driver_id:
        form.collector_type === "driver" ? form.collected_by_driver_id : null,
      collector_name: collectorName,
      note: form.note?.trim() || null,
      receipt_url: form.receipt_url || null,
      updated_by: actorName,
    };

    setSaving(true);
    try {
      let error;
      if (form.id) {
        ({ error } = await supabase
          .from("booking_payments")
          .update(payload)
          .eq("id", form.id));
      } else {
        ({ error } = await supabase
          .from("booking_payments")
          .insert({ ...payload, source: "admin", created_by: actorName }));
      }
      if (error) throw error;

      showToast?.(form.id ? "Đã cập nhật khoản thu!" : "Đã thêm khoản thu!");
      setShowForm(false);
      await loadAll();
      onChanged?.();
    } catch (err) {
      console.error("Save payment error:", err);
      showToast?.(err.message || "Lưu khoản thu thất bại!", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleSoftDelete(p) {
    if (!confirm(`Xóa khoản thu ${formatVND(p.amount)}? Lịch sử xóa vẫn được lưu lại.`)) {
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase
        .from("booking_payments")
        .update({
          is_deleted: true,
          deleted_at: new Date().toISOString(),
          deleted_by: actorName,
          updated_by: actorName,
        })
        .eq("id", p.id);
      if (error) throw error;

      showToast?.("Đã xóa khoản thu (có lưu lịch sử).");
      await loadAll();
      onChanged?.();
    } catch (err) {
      showToast?.(err.message || "Không thể xóa khoản thu!", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleReconcile(p) {
    const nextVal = !p.reconciled;
    setSaving(true);
    try {
      const { error } = await supabase
        .from("booking_payments")
        .update({
          reconciled: nextVal,
          reconciled_at: nextVal ? new Date().toISOString() : null,
          reconciled_by: nextVal ? actorName : null,
          updated_by: actorName,
        })
        .eq("id", p.id);
      if (error) throw error;

      showToast?.(nextVal ? "Đã xác nhận đối soát!" : "Đã bỏ đối soát!");
      await loadAll();
      onChanged?.();
    } catch (err) {
      showToast?.(err.message || "Không thể cập nhật đối soát!", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleLock() {
    const nextLock = !isLocked;
    const msg = nextLock
      ? "Khóa chuyến này sau khi đối soát? Khi khóa sẽ không thêm/sửa/xóa khoản thu được."
      : "Mở khóa chuyến này để chỉnh sửa khoản thu?";
    if (!confirm(msg)) return;

    setSaving(true);
    try {
      const { error } = await supabase.rpc("set_booking_lock", {
        p_booking_id: bookingId,
        p_locked: nextLock,
        p_actor_name: actorName,
      });
      if (error) throw error;

      showToast?.(nextLock ? "Đã khóa chuyến!" : "Đã mở khóa chuyến!");
      await loadAll();
      onChanged?.();
    } catch (err) {
      showToast?.(err.message || "Không thể khóa/mở khóa chuyến!", "error");
    } finally {
      setSaving(false);
    }
  }

  const driverHolding = payments
    .filter((p) => p.collector_type === "driver" && !p.reconciled)
    .reduce((sum, p) => sum + (p.payment_type === "refund" ? -p.amount : p.amount), 0);

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[1200] p-3">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* HEADER */}
        <div className="flex items-start justify-between gap-4 p-5 border-b border-slate-700 bg-slate-950/60">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-bold text-white">Thu tiền & Đối soát</h2>
              {booking?.booking_code && (
                <span className="px-2 py-0.5 text-xs font-mono rounded bg-slate-800 border border-slate-600 text-sky-300">
                  {booking.booking_code}
                </span>
              )}
              <span className={`px-2 py-0.5 text-xs rounded border ${payBadge.className}`}>
                {payBadge.label}
              </span>
              {isLocked && (
                <span className="px-2 py-0.5 text-xs rounded border bg-amber-500/20 text-amber-300 border-amber-500/40 flex items-center gap-1">
                  <HiLockClosed className="w-3.5 h-3.5" /> Đã khóa
                </span>
              )}
            </div>
            {booking && (
              <p className="text-sm text-slate-400 mt-1">
                {booking.full_name} • {booking.phone || "—"} • Ngày {booking.date || "—"}
              </p>
            )}
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
          >
            <HiXMark className="w-6 h-6" />
          </button>
        </div>

        {/* SUMMARY STRIP */}
        {booking && (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 p-4 bg-slate-800/40 border-b border-slate-700 text-sm">
            <SummaryBox label="Tổng giá" value={formatVND(booking.total_price)} color="text-white" />
            <SummaryBox label="Tiền cọc" value={formatVND(booking.deposit_amount)} color="text-sky-300" />
            <SummaryBox label="Đã thu" value={formatVND(booking.paid_amount)} color="text-emerald-400" />
            <SummaryBox
              label={booking.remaining_amount < 0 ? "Thu dư" : "Còn nợ"}
              value={formatVND(Math.abs(booking.remaining_amount || 0))}
              color={
                booking.remaining_amount > 0
                  ? "text-rose-400"
                  : booking.remaining_amount < 0
                    ? "text-purple-300"
                    : "text-emerald-300"
              }
            />
            <SummaryBox
              label="Tài xế đang giữ"
              value={formatVND(driverHolding)}
              color={driverHolding > 0 ? "text-amber-300" : "text-slate-400"}
            />
          </div>
        )}

        {/* ACTION BAR & TABS */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-slate-800">
          <div className="flex gap-2">
            <button
              onClick={() => setTab("payments")}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
                tab === "payments"
                  ? "bg-blue-600 text-white"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              Các lần thu ({payments.length})
            </button>
            <button
              onClick={() => setTab("logs")}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1 ${
                tab === "logs"
                  ? "bg-blue-600 text-white"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              <HiClock className="w-4 h-4" /> Lịch sử sửa/xóa ({logs.length})
            </button>
          </div>

          <div className="flex gap-2">
            <button
              onClick={handleToggleLock}
              disabled={saving || loading}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1 disabled:opacity-50 ${
                isLocked
                  ? "bg-amber-600 hover:bg-amber-500 text-white"
                  : "bg-slate-700 hover:bg-slate-600 text-slate-200"
              }`}
            >
              {isLocked ? (
                <>
                  <HiLockOpen className="w-4 h-4" /> Mở khóa chuyến
                </>
              ) : (
                <>
                  <HiLockClosed className="w-4 h-4" /> Khóa chuyến
                </>
              )}
            </button>

            {!isLocked && (
              <button
                onClick={openAddForm}
                disabled={saving || loading}
                className="px-3 py-1.5 rounded-lg text-sm font-medium bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1"
              >
                <HiPlus className="w-4 h-4" /> Thêm lần thu
              </button>
            )}
          </div>
        </div>

        {/* BODY */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading ? (
            <div className="text-center py-10 text-slate-400">Đang tải dữ liệu...</div>
          ) : tab === "payments" ? (
            <>
              {/* ADD / EDIT FORM */}
              {showForm && !isLocked && (
                <form
                  onSubmit={handleSavePayment}
                  className="bg-slate-800/80 border border-slate-600 rounded-xl p-4 space-y-3 text-sm"
                >
                  <div className="font-semibold text-white">
                    {form.id ? "Sửa khoản thu" : "Ghi nhận lần thu mới"}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="text-xs text-slate-400 block mb-1">Loại</label>
                      <select
                        className="w-full p-2 rounded bg-slate-900 border border-slate-700"
                        value={form.payment_type}
                        onChange={(e) => setForm({ ...form, payment_type: e.target.value })}
                      >
                        <option value="deposit">Tiền cọc</option>
                        <option value="payment">Thu tiền</option>
                        <option value="refund">Hoàn tiền khách</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-xs text-slate-400 block mb-1">Ngày giờ thu</label>
                      <input
                        type="datetime-local"
                        className="w-full p-2 rounded bg-slate-900 border border-slate-700"
                        value={form.paid_at}
                        onChange={(e) => setForm({ ...form, paid_at: e.target.value })}
                      />
                    </div>

                    <div>
                      <label className="text-xs text-slate-400 block mb-1">Số tiền (VND)</label>
                      <input
                        type="number"
                        min="1"
                        step="1000"
                        placeholder="VD: 500000"
                        className="w-full p-2 rounded bg-slate-900 border border-slate-700"
                        value={form.amount}
                        onChange={(e) => setForm({ ...form, amount: e.target.value })}
                        required
                      />
                    </div>

                    <div>
                      <label className="text-xs text-slate-400 block mb-1">Hình thức</label>
                      <select
                        className="w-full p-2 rounded bg-slate-900 border border-slate-700"
                        value={form.method}
                        onChange={(e) => setForm({ ...form, method: e.target.value })}
                      >
                        <option value="cash">Tiền mặt</option>
                        <option value="transfer">Chuyển khoản</option>
                        <option value="card">Thẻ</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-xs text-slate-400 block mb-1">Người thu</label>
                      <select
                        className="w-full p-2 rounded bg-slate-900 border border-slate-700"
                        value={form.collector_type}
                        onChange={(e) => {
                          const ct = e.target.value;
                          setForm({
                            ...form,
                            collector_type: ct,
                            collected_by_driver_id: ct === "driver" ? form.collected_by_driver_id : "",
                            collector_name: ct === "office" ? "Văn phòng" : "",
                          });
                        }}
                      >
                        <option value="office">Văn phòng</option>
                        <option value="driver">Tài xế</option>
                      </select>
                    </div>

                    {form.collector_type === "driver" ? (
                      <div>
                        <label className="text-xs text-slate-400 block mb-1">Chọn tài xế</label>
                        <select
                          className="w-full p-2 rounded bg-slate-900 border border-slate-700"
                          value={form.collected_by_driver_id}
                          onChange={(e) => {
                            const d = drivers.find((x) => x.id === e.target.value);
                            setForm({
                              ...form,
                              collected_by_driver_id: e.target.value,
                              collector_name: d?.full_name || "",
                            });
                          }}
                          required
                        >
                          <option value="">— Chọn tài xế —</option>
                          {drivers.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.full_name} • {d.phone}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div>
                        <label className="text-xs text-slate-400 block mb-1">Tên người thu (VP)</label>
                        <input
                          type="text"
                          className="w-full p-2 rounded bg-slate-900 border border-slate-700"
                          value={form.collector_name}
                          onChange={(e) => setForm({ ...form, collector_name: e.target.value })}
                          placeholder="Văn phòng"
                        />
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-slate-400 block mb-1">Ghi chú</label>
                      <input
                        type="text"
                        className="w-full p-2 rounded bg-slate-900 border border-slate-700"
                        value={form.note}
                        onChange={(e) => setForm({ ...form, note: e.target.value })}
                        placeholder="Mã giao dịch, ghi chú..."
                      />
                    </div>

                    <div>
                      <label className="text-xs text-slate-400 block mb-1">Ảnh biên lai (tùy chọn)</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/heic"
                          onChange={handleUploadReceipt}
                          className="text-xs text-slate-300 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:bg-slate-700 file:text-white"
                        />
                        {uploading && <span className="text-xs text-sky-300">Đang tải...</span>}
                        {form.receipt_url && (
                          <button
                            type="button"
                            onClick={() => setPreviewUrl(form.receipt_url)}
                            className="text-xs text-emerald-400 underline whitespace-nowrap"
                          >
                            Xem ảnh
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowForm(false)}
                      className="px-4 py-1.5 rounded bg-slate-700 hover:bg-slate-600"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={saving || uploading}
                      className="px-4 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium disabled:opacity-50"
                    >
                      {saving ? "Đang lưu..." : "Lưu khoản thu"}
                    </button>
                  </div>
                </form>
              )}

              {/* PAYMENTS TABLE */}
              {payments.length === 0 ? (
                <div className="text-center py-8 text-slate-500 italic border border-dashed border-slate-700 rounded-xl">
                  Chưa có khoản thu nào cho booking này.
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-700 rounded-xl">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-800 text-slate-300 text-xs uppercase">
                      <tr>
                        <th className="px-3 py-2 text-left">Ngày giờ</th>
                        <th className="px-3 py-2 text-left">Loại / Hình thức</th>
                        <th className="px-3 py-2 text-left">Người thu</th>
                        <th className="px-3 py-2 text-right">Số tiền</th>
                        <th className="px-3 py-2 text-center">Đối soát</th>
                        <th className="px-3 py-2 text-left">Ghi chú / Biên lai</th>
                        <th className="px-3 py-2 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {payments.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-800/40">
                          <td className="px-3 py-2 whitespace-nowrap">
                            <div>{formatDateTimeVN(p.paid_at)}</div>
                            <div className="text-[11px] text-slate-500">
                              Nguồn: {p.source === "driver" ? "Tài xế báo" : "Admin"}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-medium">
                              {PAYMENT_TYPE_LABELS[p.payment_type] || p.payment_type}
                            </div>
                            <div className="text-xs text-slate-400">
                              {PAYMENT_METHOD_LABELS[p.method] || p.method}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <div>{p.collector_name || "—"}</div>
                            <div className="text-xs text-slate-400">
                              {COLLECTOR_TYPE_LABELS[p.collector_type] || p.collector_type}
                            </div>
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-bold whitespace-nowrap ${
                              p.payment_type === "refund" ? "text-rose-400" : "text-emerald-400"
                            }`}
                          >
                            {p.payment_type === "refund" ? "-" : ""}
                            {formatVND(p.amount)}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <button
                              disabled={isLocked || saving}
                              onClick={() => handleToggleReconcile(p)}
                              className={`px-2 py-1 rounded text-xs inline-flex items-center gap-1 border disabled:opacity-50 ${
                                p.reconciled
                                  ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                                  : "bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25"
                              }`}
                              title={isLocked ? "Đã khóa chuyến" : "Bấm để đổi trạng thái đối soát"}
                            >
                              <HiCheckCircle className="w-3.5 h-3.5" />
                              {p.reconciled ? "Đã đối soát" : "Chưa đối soát"}
                            </button>
                          </td>
                          <td className="px-3 py-2 text-xs">
                            <div className="text-slate-300">{p.note || "—"}</div>
                            {p.receipt_url && (
                              <button
                                onClick={() => setPreviewUrl(p.receipt_url)}
                                className="text-sky-400 hover:underline inline-flex items-center gap-1 mt-0.5"
                              >
                                <HiPhoto className="w-3.5 h-3.5" /> Xem biên lai
                              </button>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {!isLocked && (
                              <div className="inline-flex gap-1">
                                <button
                                  onClick={() => openEditForm(p)}
                                  className="p-1.5 rounded bg-slate-700 hover:bg-slate-600"
                                  title="Sửa khoản thu"
                                >
                                  <HiPencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => handleSoftDelete(p)}
                                  className="p-1.5 rounded bg-rose-700/70 hover:bg-rose-600 text-rose-100"
                                  title="Xóa khoản thu (lưu lịch sử)"
                                >
                                  <HiTrash className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : (
            /* AUDIT LOGS */
            <div className="space-y-2">
              {logs.length === 0 ? (
                <div className="text-center py-8 text-slate-500 italic">
                  Chưa có lịch sử thao tác nào.
                </div>
              ) : (
                logs.map((log) => {
                  const oldAmt = log.old_data?.amount;
                  const newAmt = log.new_data?.amount;
                  return (
                    <div
                      key={log.id}
                      className="p-3 rounded-xl bg-slate-800/60 border border-slate-700 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="font-semibold text-sky-300">
                          {AUDIT_ACTION_LABELS[log.action] || log.action}
                        </span>
                        <span className="text-slate-400">
                          {formatDateTimeVN(log.created_at)} • {log.actor_name || "—"} (
                          {log.actor_role || "—"})
                        </span>
                      </div>
                      {(oldAmt !== undefined || newAmt !== undefined) && (
                        <div className="text-slate-300">
                          Số tiền:{" "}
                          {oldAmt !== undefined && (
                            <span className="line-through text-slate-500 mr-2">
                              {formatVND(oldAmt)}
                            </span>
                          )}
                          {newAmt !== undefined && (
                            <span className="text-emerald-400 font-semibold">
                              {formatVND(newAmt)}
                            </span>
                          )}
                          {log.new_data?.method && (
                            <span className="ml-2 text-slate-400">
                              • {PAYMENT_METHOD_LABELS[log.new_data.method] || log.new_data.method}
                            </span>
                          )}
                          {log.new_data?.collector_name && (
                            <span className="ml-2 text-slate-400">
                              • {log.new_data.collector_name}
                            </span>
                          )}
                        </div>
                      )}
                      {log.new_data?.note && (
                        <div className="text-slate-400">Ghi chú: {log.new_data.note}</div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* RECEIPT LIGHTBOX */}
      {previewUrl && (
        <div
          className="fixed inset-0 bg-black/85 flex items-center justify-center z-[1400] p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <img
            src={previewUrl}
            alt="Ảnh biên lai"
            className="max-w-full max-h-[85vh] rounded-xl border border-slate-600"
          />
        </div>
      )}
    </div>
  );
}

function SummaryBox({ label, value, color }) {
  return (
    <div className="bg-slate-900/70 rounded-xl p-3 border border-slate-700/70">
      <div className="text-[11px] text-slate-400 uppercase">{label}</div>
      <div className={`text-base font-bold mt-0.5 ${color}`}>{value}</div>
    </div>
  );
}
