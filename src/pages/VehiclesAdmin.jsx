import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase.js";
import { HiTrash, HiPencil, HiPlus } from "react-icons/hi2";

export default function VehiclesAdmin() {
  const [vehicles, setVehicles] = useState([]);
  const [drivers, setDrivers] = useState([]);

  const [search, setSearch] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState("add"); // add | edit
  const [form, setForm] = useState(null);
  const [expenseVehicle, setExpenseVehicle] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [expForm, setExpForm] = useState({
    expense_date: new Date().toISOString().slice(0, 10),
    category: "maintenance",
    amount: "",
    odometer_km: "",
    next_due_date: "",
    note: "",
  });

  const [loadingPage, setLoadingPage] = useState(true);
  const [loadingSave, setLoadingSave] = useState(false);
  const [loadingDelete, setLoadingDelete] = useState(false);

  const [toast, setToast] = useState(null);

  function showToast(message, type = "success") {
    setToast({ message, type });
    setTimeout(() => setToast(null), 2500);
  }

  // Load drivers
  async function loadDrivers() {
    const { data } = await supabase.from("drivers").select("*").order("full_name");
    setDrivers(data || []);
  }

  // Load vehicles
  async function loadVehicles() {
    setLoadingPage(true);

    let query = supabase.from("vehicles").select("*");

    if (search) {
      query = query.ilike("plate_number", `%${search}%`);
    }

    const { data, error } = await query;

    setLoadingPage(false);

    if (error) return;

    setVehicles(data || []);
  }

  useEffect(() => {
    loadDrivers();
    loadVehicles();
  }, [search]);

  // Open modal to add
  const openAddModal = () => {
    setForm({
      plate_number: "",
      brand: "",
      model: "",
      seats: 7,
      status: "available",
      driver_id: "",
      inspection_expiry: "",
      insurance_expiry: "",
      next_maintenance_date: "",
      next_oil_change_date: "",
      road_fee_expiry: "",
      note: "",
    });
    setModalMode("add");
    setModalOpen(true);
  };

  // Open edit modal
  const openEditModal = (v) => {
    setForm({
      id: v.id,
      plate_number: v.plate_number ?? "",
      brand: v.brand ?? "",
      model: v.model ?? "",
      seats: v.seats ?? 7,
      status: v.status ?? "available",
      driver_id: v.driver_id ?? "",
      inspection_expiry: v.inspection_expiry ?? "",
      insurance_expiry: v.insurance_expiry ?? "",
      next_maintenance_date: v.next_maintenance_date ?? "",
      next_oil_change_date: v.next_oil_change_date ?? "",
      road_fee_expiry: v.road_fee_expiry ?? "",
      note: v.note ?? "",
    });
    setModalMode("edit");
    setModalOpen(true);
  };

  // Delete
  const handleDelete = async (id) => {
    if (!confirm("Xóa xe này?")) return;

    setLoadingDelete(true);

    const { error } = await supabase.from("vehicles").delete().eq("id", id);

    setLoadingDelete(false);

    if (error) {
      showToast("Xóa thất bại!", "error");
      return;
    }

    showToast("Đã xóa xe!", "success");
    loadVehicles();
  };

  // Save
  const handleSave = async () => {
    if (!form) return;

    setLoadingSave(true);

    const payload = {
      plate_number: form.plate_number,
      brand: form.brand,
      model: form.model,
      seats: Number(form.seats),
      status: form.status,
      driver_id: form.driver_id || null,
      inspection_expiry: form.inspection_expiry || null,
      insurance_expiry: form.insurance_expiry || null,
      next_maintenance_date: form.next_maintenance_date || null,
      next_oil_change_date: form.next_oil_change_date || null,
      road_fee_expiry: form.road_fee_expiry || null,
      note: form.note,
    };

    let error = null;

    if (modalMode === "add") {
      const res = await supabase.from("vehicles").insert(payload);
      error = res.error;
    } else {
      const res = await supabase.from("vehicles").update(payload).eq("id", form.id);
      error = res.error;
    }

    setLoadingSave(false);

    if (error) {
      showToast("Lưu thất bại!", "error");
      return;
    }

    showToast("Lưu thành công!", "success");
    setModalOpen(false);
    setForm(null);
    loadVehicles();
  };

  async function openExpensesModal(v) {
    setExpenseVehicle(v);
    const { data } = await supabase
      .from("vehicle_expenses")
      .select("*")
      .eq("vehicle_id", v.id)
      .order("expense_date", { ascending: false });
    setExpenses(data || []);
  }

  async function handleSaveExpense(e) {
    e.preventDefault();
    if (!expenseVehicle) return;
    const { error } = await supabase.from("vehicle_expenses").insert({
      vehicle_id: expenseVehicle.id,
      expense_date: expForm.expense_date,
      category: expForm.category,
      amount: Math.round(Number(expForm.amount) || 0),
      odometer_km: expForm.odometer_km ? Number(expForm.odometer_km) : null,
      next_due_date: expForm.next_due_date || null,
      note: expForm.note || null,
    });
    if (error) return showToast(error.message || "Lưu chi phí thất bại!", "error");
    showToast("Đã ghi nhận chi phí xe!");
    setExpForm({ ...expForm, amount: "", odometer_km: "", next_due_date: "", note: "" });
    openExpensesModal(expenseVehicle);
  }

  function renderExpiryTag(label, dateStr) {
    if (!dateStr) return null;
    const now = new Date();
    const d = new Date(dateStr);
    const diffDays = Math.ceil((d - now) / (1000 * 60 * 60 * 24));
    const cls =
      diffDays < 0
        ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
        : diffDays <= 30
          ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
          : "bg-slate-800 text-slate-300 border-slate-700";
    return (
      <span className={`px-2 py-0.5 text-[10px] rounded border ${cls}`}>
        {label}: {dateStr} {diffDays < 0 ? "(Hết hạn)" : diffDays <= 30 ? `(Còn ${diffDays}n)` : ""}
      </span>
    );
  }

  return (
    <div className="p-6 text-slate-200 relative">

      <h1 className="text-2xl font-bold mb-6">Quản lý xe</h1>

      {/* SEARCH + ADD */}
      <div className="flex items-center gap-4 mb-6">
        <input
          placeholder="Tìm biển số..."
          className="bg-slate-800 p-2 rounded w-[220px]"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <button
          onClick={openAddModal}
          className="px-4 py-2 bg-blue-600 rounded flex items-center gap-2 hover:bg-blue-500"
        >
          <HiPlus /> Thêm xe
        </button>
      </div>

      {/* VEHICLES LIST */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {vehicles.map((v) => (
          <div
            key={v.id}
            className="bg-[#1E293B] border border-slate-700 rounded-xl p-4 shadow"
          >
            <div className="font-semibold text-lg mb-1">{v.plate_number}</div>
            <div className="text-slate-400 text-sm">
              {v.brand} {v.model} • {v.seats} chỗ
            </div>
            <div className="mt-2 text-sm">
              <strong>Trạng thái:</strong> {v.status}
            </div>

            <div className="mt-1 text-sm">
              <strong>Tài xế:</strong>{" "}
              {drivers.find((d) => d.id === v.driver_id)?.full_name || "—"}
            </div>

            <div className="mt-2 flex flex-wrap gap-1">
              {renderExpiryTag("Đăng kiểm", v.inspection_expiry)}
              {renderExpiryTag("Bảo hiểm", v.insurance_expiry)}
              {renderExpiryTag("Bảo dưỡng", v.next_maintenance_date)}
              {renderExpiryTag("Thay nhớt", v.next_oil_change_date)}
              {renderExpiryTag("Phí ĐB", v.road_fee_expiry)}
            </div>

            <div className="flex justify-between items-center mt-4">
              <button
                onClick={() => openExpensesModal(v)}
                className="px-2.5 py-1 text-xs rounded bg-amber-600/80 hover:bg-amber-500 text-white"
              >
                Chi phí & Bảo dưỡng
              </button>
              <div className="flex gap-2">
                <button
                  onClick={() => openEditModal(v)}
                  className="p-2 rounded hover:bg-slate-600"
                >
                  <HiPencil />
                </button>

                <button
                  onClick={() => handleDelete(v.id)}
                  className="p-2 rounded hover:bg-red-600 hover:text-white"
                >
                  <HiTrash />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* MODAL (SAFE RENDER) */}
      {modalOpen && form && (
        <div className="fixed inset-0 bg-black/40 flex justify-center items-center z-50">
          <div className="relative bg-[#1E293B] p-6 rounded-xl w-[420px] max-h-[85vh] overflow-y-auto">

            {loadingSave && (
              <div className="absolute inset-0 bg-black/50 flex justify-center items-center rounded-xl">
                <div className="w-10 h-10 border-4 border-white border-t-transparent rounded-full animate-spin"></div>
              </div>
            )}

            <h2 className="text-xl font-bold mb-4">
              {modalMode === "add" ? "Thêm xe" : "Sửa xe"}
            </h2>

            <div className="space-y-3 text-sm">
              <Field label="Biển số" value={form.plate_number} onChange={(v)=>setForm({...form, plate_number:v})}/>
              <Field label="Hãng" value={form.brand} onChange={(v)=>setForm({...form, brand:v})}/>
              <Field label="Dòng xe" value={form.model} onChange={(v)=>setForm({...form, model:v})}/>
              <Field label="Số ghế" value={form.seats} onChange={(v)=>setForm({...form, seats:v})}/>

              <div>
                <div className="text-xs mb-1">Trạng thái</div>
                <select
                  className="p-2 bg-slate-700 rounded w-full"
                  value={form.status}
                  onChange={(e)=>setForm({...form, status:e.target.value})}
                >
                  <option value="available">Đang rảnh</option>
                  <option value="in_service">Đang chạy</option>
                  <option value="repairing">Đang sửa</option>
                </select>
              </div>

              <div>
                <div className="text-xs mb-1">Tài xế phụ trách</div>
                <select
                  className="p-2 bg-slate-700 rounded w-full"
                  value={form.driver_id || ""}
                  onChange={(e)=>setForm({...form, driver_id:e.target.value})}
                >
                  <option value="">— Không có —</option>
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>{d.full_name}</option>
                  ))}
                </select>
              </div>

              <Field label="Hạn đăng kiểm" type="date" value={form.inspection_expiry} onChange={(v)=>setForm({...form, inspection_expiry:v})}/>
              <Field label="Hạn bảo hiểm" type="date" value={form.insurance_expiry} onChange={(v)=>setForm({...form, insurance_expiry:v})}/>
              <Field label="Lịch bảo dưỡng kế tiếp" type="date" value={form.next_maintenance_date} onChange={(v)=>setForm({...form, next_maintenance_date:v})}/>
              <Field label="Lịch thay nhớt kế tiếp" type="date" value={form.next_oil_change_date} onChange={(v)=>setForm({...form, next_oil_change_date:v})}/>
              <Field label="Hạn phí đường bộ" type="date" value={form.road_fee_expiry} onChange={(v)=>setForm({...form, road_fee_expiry:v})}/>
              <Field label="Ghi chú" value={form.note} onChange={(v)=>setForm({...form, note:v})}/>
            </div>

            <div className="flex justify-end mt-4 gap-3">
              <button className="px-4 py-2 bg-slate-600 rounded" onClick={()=>setModalOpen(false)}>
                Đóng
              </button>
              <button className="px-4 py-2 bg-blue-600 rounded" onClick={handleSave}>
                Lưu
              </button>
            </div>

          </div>
        </div>
      )}

      {/* VEHICLE EXPENSES MODAL */}
      {expenseVehicle && (
        <div className="fixed inset-0 bg-black/60 flex justify-center items-center z-[1100] p-3">
          <div className="bg-slate-900 border border-slate-700 rounded-xl p-5 w-full max-w-2xl max-h-[85vh] overflow-y-auto space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold text-white">
                Chi phí & Bảo dưỡng — {expenseVehicle.plate_number}
              </h2>
              <button
                onClick={() => setExpenseVehicle(null)}
                className="px-3 py-1 rounded bg-slate-700 text-xs"
              >
                Đóng
              </button>
            </div>

            <form onSubmit={handleSaveExpense} className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs bg-slate-800/70 p-3 rounded-lg border border-slate-700">
              <input
                type="date"
                required
                className="p-2 rounded bg-slate-900 border border-slate-700"
                value={expForm.expense_date}
                onChange={(e) => setExpForm({ ...expForm, expense_date: e.target.value })}
              />
              <select
                className="p-2 rounded bg-slate-900 border border-slate-700"
                value={expForm.category}
                onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
              >
                <option value="maintenance">Bảo dưỡng</option>
                <option value="oil_change">Thay nhớt</option>
                <option value="inspection">Đăng kiểm</option>
                <option value="insurance">Bảo hiểm</option>
                <option value="repair">Sửa chữa</option>
                <option value="fuel">Nhiên liệu</option>
                <option value="other">Khác</option>
              </select>
              <input
                type="number"
                required
                placeholder="Số tiền (VND)"
                className="p-2 rounded bg-slate-900 border border-slate-700"
                value={expForm.amount}
                onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })}
              />
              <input
                type="number"
                placeholder="Số km (tùy chọn)"
                className="p-2 rounded bg-slate-900 border border-slate-700"
                value={expForm.odometer_km}
                onChange={(e) => setExpForm({ ...expForm, odometer_km: e.target.value })}
              />
              <input
                type="text"
                placeholder="Ghi chú"
                className="p-2 rounded bg-slate-900 border border-slate-700"
                value={expForm.note}
                onChange={(e) => setExpForm({ ...expForm, note: e.target.value })}
              />
              <button type="submit" className="p-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold">
                + Thêm chi phí
              </button>
            </form>

            <div className="space-y-2 text-xs">
              {expenses.length === 0 ? (
                <div className="text-slate-500 italic text-center py-4">Chưa có chi phí nào cho xe này.</div>
              ) : (
                expenses.map((ex) => (
                  <div key={ex.id} className="p-2.5 rounded bg-slate-800 border border-slate-700 flex justify-between items-center">
                    <div>
                      <b>{ex.expense_date}</b> • {ex.category} {ex.odometer_km ? `• ${ex.odometer_km} km` : ""}
                      <div className="text-slate-400">{ex.note || "—"}</div>
                    </div>
                    <div className="font-bold text-amber-300">
                      {Number(ex.amount || 0).toLocaleString("vi-VN")} đ
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* PAGE LOADING */}
      {(loadingPage || loadingDelete) && (
        <div className="fixed inset-0 bg-black/30 flex justify-center items-center z-[999]">
          <div className="w-12 h-12 border-4 border-white border-t-transparent rounded-full animate-spin"></div>
        </div>
      )}

      {/* TOAST */}
      {toast && (
        <div
          className={`fixed top-5 right-5 px-4 py-2 rounded shadow-lg text-white z-[2000]
            ${toast.type === "success" ? "bg-green-600" : "bg-red-600"}`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}

function Field({ label, value, onChange, type = "text" }) {
  return (
    <div>
      <div className="text-xs mb-1">{label}</div>
      <input
        type={type}
        className="p-2 bg-slate-700 rounded w-full"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
