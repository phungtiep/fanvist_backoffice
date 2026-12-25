// src/pages/CustomersAdmin.jsx
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase.js";
import { HiPlus, HiPencil, HiTrash, HiEye, HiXMark } from "react-icons/hi2";
import {
  formatVND,
  formatDateVN,
  normalizePhone,
  getPaymentStatusMeta,
} from "../utils/formatters.js";

export default function CustomersAdmin() {
  const [customers, setCustomers] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({ id: null, full_name: "", phone: "", email: "", note: "" });
  const [saving, setSaving] = useState(false);

  const [historyCustomer, setHistoryCustomer] = useState(null);
  const [historyTrips, setHistoryTrips] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  function showToast(message, type = "success") {
    setToast({ message, type });
    setTimeout(() => setToast(null), 2500);
  }

  async function loadCustomers() {
    setLoading(true);
    let q = supabase
      .from("v_customer_stats")
      .select("*")
      .order("total_spent", { ascending: false });

    const s = search.trim();
    if (s) {
      const normalized = normalizePhone(s);
      q = q.or(`full_name.ilike.%${s}%,phone.ilike.%${normalized}%`);
    }

    const { data, error } = await q.limit(300);
    setLoading(false);
    if (error) {
      showToast(error.message || "Không tải được danh sách khách hàng!", "error");
      return;
    }
    setCustomers(data || []);
  }

  useEffect(() => {
    loadCustomers();
  }, [search]);

  async function openHistory(c) {
    setHistoryCustomer(c);
    setLoadingHistory(true);
    const { data } = await supabase
      .from("bookings")
      .select("id, booking_code, date, time, route, custom_route, total_price, paid_amount, remaining_amount, payment_status, status")
      .or(`customer_id.eq.${c.id},phone.eq.${c.phone}`)
      .order("date", { ascending: false });
    setHistoryTrips(data || []);
    setLoadingHistory(false);
  }

  async function handleSave(e) {
    e.preventDefault();
    const phone = normalizePhone(form.phone);
    if (!form.full_name.trim() || !phone) {
      return showToast("Vui lòng nhập tên và số điện thoại!", "error");
    }

    setSaving(true);
    const payload = {
      full_name: form.full_name.trim(),
      phone,
      email: form.email?.trim() || null,
      note: form.note?.trim() || null,
      updated_at: new Date().toISOString(),
    };

    const { error } = form.id
      ? await supabase.from("customers").update(payload).eq("id", form.id)
      : await supabase.from("customers").insert(payload);

    setSaving(false);
    if (error) {
      return showToast(error.message || "Lưu khách hàng thất bại!", "error");
    }
    showToast("Đã lưu khách hàng!");
    setFormOpen(false);
    loadCustomers();
  }

  async function handleDelete(c) {
    if (!confirm(`Xóa khách hàng ${c.full_name} (${c.phone})?`)) return;
    const { error } = await supabase.from("customers").delete().eq("id", c.id);
    if (error) {
      return showToast(error.message || "Không thể xóa khách hàng!", "error");
    }
    showToast("Đã xóa khách hàng!");
    loadCustomers();
  }

  return (
    <div className="p-6 text-slate-200 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Khách hàng</h1>
          <p className="text-sm text-slate-400">
            Quản lý thông tin, lịch sử chuyến, tổng chi tiêu và công nợ theo SĐT
          </p>
        </div>

        <button
          onClick={() => {
            setForm({ id: null, full_name: "", phone: "", email: "", note: "" });
            setFormOpen(true);
          }}
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm flex items-center gap-2"
        >
          <HiPlus className="w-4 h-4" /> Thêm khách hàng
        </button>
      </div>

      <input
        placeholder="Tìm tên hoặc SĐT (không khoảng trắng)..."
        className="w-full max-w-md p-3 rounded-lg bg-slate-800 border border-slate-700 text-sm"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      <div className="bg-slate-800/60 border border-slate-700 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-900/70 text-slate-300 text-xs uppercase">
            <tr>
              <th className="px-4 py-3 text-left">Khách hàng</th>
              <th className="px-4 py-3 text-left">SĐT</th>
              <th className="px-4 py-3 text-right">Số chuyến</th>
              <th className="px-4 py-3 text-right">Tổng chi tiêu</th>
              <th className="px-4 py-3 text-right">Đã trả</th>
              <th className="px-4 py-3 text-right">Công nợ</th>
              <th className="px-4 py-3 text-left">Chuyến gần nhất</th>
              <th className="px-4 py-3 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700/60">
            {loading ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-400">
                  Đang tải dữ liệu...
                </td>
              </tr>
            ) : customers.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-500 italic">
                  Không tìm thấy khách hàng.
                </td>
              </tr>
            ) : (
              customers.map((c) => (
                <tr key={c.id} className="hover:bg-slate-700/30">
                  <td className="px-4 py-3 font-medium">
                    <div>{c.full_name}</div>
                    {c.email && <div className="text-xs text-slate-400">{c.email}</div>}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-sky-300">{c.phone}</td>
                  <td className="px-4 py-3 text-right">{c.trip_count}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">{formatVND(c.total_spent)}</td>
                  <td className="px-4 py-3 text-right text-emerald-400 whitespace-nowrap">
                    {formatVND(c.total_paid)}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-semibold whitespace-nowrap ${
                      Number(c.total_debt) > 0 ? "text-rose-400" : "text-slate-400"
                    }`}
                  >
                    {formatVND(c.total_debt)}
                  </td>
                  <td className="px-4 py-3 text-xs">{formatDateVN(c.last_trip_date)}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                    <button
                      onClick={() => openHistory(c)}
                      className="p-1.5 rounded bg-slate-700 hover:bg-slate-600"
                      title="Lịch sử chuyến"
                    >
                      <HiEye className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => {
                        setForm({
                          id: c.id,
                          full_name: c.full_name,
                          phone: c.phone,
                          email: c.email || "",
                          note: c.note || "",
                        });
                        setFormOpen(true);
                      }}
                      className="p-1.5 rounded bg-slate-700 hover:bg-slate-600"
                      title="Sửa"
                    >
                      <HiPencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(c)}
                      className="p-1.5 rounded bg-rose-700/70 hover:bg-rose-600 text-rose-100"
                      title="Xóa"
                    >
                      <HiTrash className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* FORM MODAL */}
      {formOpen && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[1200] p-3">
          <form
            onSubmit={handleSave}
            className="bg-slate-900 border border-slate-700 rounded-xl p-6 w-full max-w-md space-y-3 text-sm"
          >
            <h2 className="text-xl font-bold text-white">
              {form.id ? "Sửa khách hàng" : "Thêm khách hàng"}
            </h2>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Họ tên</label>
              <input
                className="w-full p-2 rounded bg-slate-800 border border-slate-700"
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">
                Số điện thoại (tự xóa khoảng trắng)
              </label>
              <input
                className="w-full p-2 rounded bg-slate-800 border border-slate-700"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: normalizePhone(e.target.value) })}
                required
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Email</label>
              <input
                type="email"
                className="w-full p-2 rounded bg-slate-800 border border-slate-700"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Ghi chú</label>
              <textarea
                rows={2}
                className="w-full p-2 rounded bg-slate-800 border border-slate-700"
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="px-4 py-2 rounded bg-slate-700 hover:bg-slate-600"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded bg-blue-600 hover:bg-blue-500 text-white"
              >
                {saving ? "Đang lưu..." : "Lưu"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* HISTORY MODAL */}
      {historyCustomer && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[1200] p-3">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="p-4 border-b border-slate-700 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-white">
                  Lịch sử chuyến — {historyCustomer.full_name}
                </h2>
                <p className="text-xs text-slate-400">
                  SĐT: {historyCustomer.phone} • Tổng chi: {formatVND(historyCustomer.total_spent)} •
                  Công nợ: {formatVND(historyCustomer.total_debt)}
                </p>
              </div>
              <button onClick={() => setHistoryCustomer(null)} className="p-1.5 hover:bg-slate-800 rounded">
                <HiXMark className="w-6 h-6" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {loadingHistory ? (
                <div className="text-center py-8 text-slate-400">Đang tải...</div>
              ) : historyTrips.length === 0 ? (
                <div className="text-center py-8 text-slate-500 italic">Chưa có chuyến nào.</div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-slate-800 text-slate-300 text-xs uppercase">
                    <tr>
                      <th className="px-3 py-2 text-left">Mã</th>
                      <th className="px-3 py-2 text-left">Ngày</th>
                      <th className="px-3 py-2 text-left">Tuyến</th>
                      <th className="px-3 py-2 text-right">Tổng</th>
                      <th className="px-3 py-2 text-right">Còn nợ</th>
                      <th className="px-3 py-2 text-center">Thu tiền</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {historyTrips.map((t) => {
                      const pm = getPaymentStatusMeta(t.payment_status);
                      return (
                        <tr key={t.id}>
                          <td className="px-3 py-2 font-mono text-xs text-sky-300">{t.booking_code}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{formatDateVN(t.date)}</td>
                          <td className="px-3 py-2">{t.custom_route || t.route}</td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">{formatVND(t.total_price)}</td>
                          <td className="px-3 py-2 text-right text-rose-400 whitespace-nowrap">
                            {formatVND(t.remaining_amount ?? t.total_price)}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <span className={`px-2 py-0.5 text-[10px] rounded border ${pm.className}`}>
                              {pm.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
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
