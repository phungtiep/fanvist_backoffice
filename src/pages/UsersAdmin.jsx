// src/pages/UsersAdmin.jsx
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase.js";
import { HiPlus, HiPencil } from "react-icons/hi2";

const ROLE_LABELS = {
  admin: "Admin (Toàn quyền)",
  dispatcher: "Điều phối (Booking / Lịch / Tài xế)",
  accountant: "Kế toán (Thu tiền / Đối soát / Báo cáo)",
  driver: "Tài xế (Chỉ chuyến của mình)",
};

export default function UsersAdmin() {
  const [profiles, setProfiles] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    id: "",
    email: "",
    full_name: "",
    role: "dispatcher",
    driver_id: "",
    is_active: true,
    isEdit: false,
  });
  const [toast, setToast] = useState(null);

  function showToast(message, type = "success") {
    setToast({ message, type });
    setTimeout(() => setToast(null), 2500);
  }

  async function loadAll() {
    setLoading(true);
    const [{ data: p }, { data: d }] = await Promise.all([
      supabase.from("user_profiles").select("*").order("created_at", { ascending: false }),
      supabase.from("drivers").select("id, full_name, phone").order("full_name"),
    ]);
    setProfiles(p || []);
    setDrivers(d || []);
    setLoading(false);
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    if (!form.id.trim() || !form.email.trim()) {
      return showToast("Vui lòng nhập Auth User ID (UUID) và email!", "error");
    }

    const payload = {
      id: form.id.trim(),
      email: form.email.trim().toLowerCase(),
      full_name: form.full_name.trim() || null,
      role: form.role,
      driver_id: form.role === "driver" && form.driver_id ? form.driver_id : null,
      is_active: Boolean(form.is_active),
      updated_at: new Date().toISOString(),
    };

    const { error } = form.isEdit
      ? await supabase.from("user_profiles").update(payload).eq("id", payload.id)
      : await supabase.from("user_profiles").insert(payload);

    if (error) {
      return showToast(error.message || "Lưu phân quyền thất bại!", "error");
    }
    showToast("Đã lưu phân quyền tài khoản!");
    setModalOpen(false);
    loadAll();
  }

  return (
    <div className="p-6 text-slate-200 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Phân quyền người dùng</h1>
          <p className="text-sm text-slate-400">
            Tách quyền Admin / Điều phối / Kế toán / Tài xế dựa trên bảng <code>user_profiles</code> (không dùng <code>user_metadata</code>).
          </p>
        </div>

        <button
          onClick={() => {
            setForm({
              id: "",
              email: "",
              full_name: "",
              role: "dispatcher",
              driver_id: "",
              is_active: true,
              isEdit: false,
            });
            setModalOpen(true);
          }}
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm flex items-center gap-2"
        >
          <HiPlus className="w-4 h-4" /> Gán quyền tài khoản
        </button>
      </div>

      <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 text-xs text-amber-200">
        <b>Lưu ý an toàn:</b> Khi bảng <code>user_profiles</code> đang trống, tài khoản đã đăng nhập sẽ tạm mặc định quyền <code>admin</code> để tránh tự khóa bạn. Trước khi thêm nhân viên khác (Điều phối / Kế toán / Tài xế), hãy thêm tài khoản Admin chính của bạn vào đây trước tiên!
      </div>

      <div className="bg-slate-800/60 border border-slate-700 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-900/70 text-slate-300 text-xs uppercase">
            <tr>
              <th className="px-4 py-3 text-left">Email</th>
              <th className="px-4 py-3 text-left">Họ tên</th>
              <th className="px-4 py-3 text-left">Vai trò</th>
              <th className="px-4 py-3 text-left">Tài xế liên kết</th>
              <th className="px-4 py-3 text-center">Trạng thái</th>
              <th className="px-4 py-3 text-right">Sửa</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700/60">
            {loading ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-400">
                  Đang tải...
                </td>
              </tr>
            ) : profiles.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-500 italic">
                  Chưa thiết lập tài khoản phân quyền nào (đang chạy chế độ bootstrap Admin).
                </td>
              </tr>
            ) : (
              profiles.map((p) => (
                <tr key={p.id} className="hover:bg-slate-700/30">
                  <td className="px-4 py-3 font-medium">{p.email}</td>
                  <td className="px-4 py-3">{p.full_name || "—"}</td>
                  <td className="px-4 py-3 text-xs text-sky-300">{ROLE_LABELS[p.role] || p.role}</td>
                  <td className="px-4 py-3 text-xs">
                    {drivers.find((d) => d.id === p.driver_id)?.full_name || "—"}
                  </td>
                  <td className="px-4 py-3 text-center text-xs">
                    {p.is_active ? (
                      <span className="text-emerald-400">Hoạt động</span>
                    ) : (
                      <span className="text-rose-400">Đã khóa</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => {
                        setForm({ ...p, driver_id: p.driver_id || "", isEdit: true });
                        setModalOpen(true);
                      }}
                      className="p-1.5 rounded bg-slate-700 hover:bg-slate-600"
                    >
                      <HiPencil className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[1200] p-3">
          <form
            onSubmit={handleSave}
            className="bg-slate-900 border border-slate-700 rounded-xl p-6 w-full max-w-md space-y-3 text-sm"
          >
            <h2 className="text-xl font-bold text-white">
              {form.isEdit ? "Sửa phân quyền" : "Gán quyền tài khoản"}
            </h2>
            <div>
              <label className="text-xs text-slate-400 block mb-1">
                Supabase Auth User ID (UUID)
              </label>
              <input
                disabled={form.isEdit}
                required
                className="w-full p-2 rounded bg-slate-800 border border-slate-700 disabled:opacity-60 font-mono text-xs"
                value={form.id}
                onChange={(e) => setForm({ ...form, id: e.target.value })}
                placeholder="Lấy từ Supabase Dashboard -> Authentication -> Users"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Email</label>
              <input
                type="email"
                required
                className="w-full p-2 rounded bg-slate-800 border border-slate-700"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Họ tên</label>
              <input
                className="w-full p-2 rounded bg-slate-800 border border-slate-700"
                value={form.full_name || ""}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Vai trò</label>
              <select
                className="w-full p-2 rounded bg-slate-800 border border-slate-700"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
              >
                {Object.entries(ROLE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            {form.role === "driver" && (
              <div>
                <label className="text-xs text-slate-400 block mb-1">Liên kết tài xế</label>
                <select
                  className="w-full p-2 rounded bg-slate-800 border border-slate-700"
                  value={form.driver_id}
                  onChange={(e) => setForm({ ...form, driver_id: e.target.value })}
                >
                  <option value="">— Chọn tài xế —</option>
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.full_name} • {d.phone}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
              />
              Tài khoản đang hoạt động
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded bg-slate-700 hover:bg-slate-600"
              >
                Hủy
              </button>
              <button type="submit" className="px-4 py-2 rounded bg-blue-600 hover:bg-blue-500 text-white">
                Lưu
              </button>
            </div>
          </form>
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
