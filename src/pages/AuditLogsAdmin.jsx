// src/pages/AuditLogsAdmin.jsx
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase.js";
import { formatDateTimeVN } from "../utils/formatters.js";
import { HiArrowPath } from "react-icons/hi2";

const TABLE_LABELS = {
  bookings: "Booking",
  driver_assignments: "Nhật ký / Lương chuyến",
  drivers: "Tài xế",
  vehicles: "Xe công ty",
  vehicle_expenses: "Chi phí xe",
  customers: "Khách hàng",
  routes: "Tuyến & Giá",
  cars: "Loại xe",
};

const ACTION_COLORS = {
  INSERT: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
  UPDATE: "bg-sky-500/20 text-sky-300 border-sky-500/30",
  DELETE: "bg-rose-500/20 text-rose-300 border-rose-500/30",
};

export default function AuditLogsAdmin() {
  const [logs, setLogs] = useState([]);
  const [tableFilter, setTableFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState(null);

  async function loadLogs() {
    setLoading(true);
    let q = supabase
      .from("audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);

    if (tableFilter) q = q.eq("table_name", tableFilter);
    if (actionFilter) q = q.eq("action", actionFilter);

    const { data, error } = await q;
    setLoading(false);
    if (!error) setLogs(data || []);
  }

  useEffect(() => {
    loadLogs();
  }, [tableFilter, actionFilter]);

  return (
    <div className="p-6 text-slate-200 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Nhật ký thao tác hệ thống</h1>
          <p className="text-sm text-slate-400">
            Theo dõi ai thêm/sửa/xóa booking, giá, trạng thái, lương, xe và khách hàng
          </p>
        </div>
        <button
          onClick={loadLogs}
          className="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-sm flex items-center gap-2"
        >
          <HiArrowPath className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          Làm mới
        </button>
      </div>

      <div className="flex flex-wrap gap-3 text-sm">
        <select
          className="p-2.5 rounded-lg bg-slate-800 border border-slate-700"
          value={tableFilter}
          onChange={(e) => setTableFilter(e.target.value)}
        >
          <option value="">Tất cả bảng dữ liệu</option>
          {Object.entries(TABLE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>

        <select
          className="p-2.5 rounded-lg bg-slate-800 border border-slate-700"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
        >
          <option value="">Tất cả hành động</option>
          <option value="INSERT">Thêm mới (INSERT)</option>
          <option value="UPDATE">Cập nhật (UPDATE)</option>
          <option value="DELETE">Xóa (DELETE)</option>
        </select>
      </div>

      <div className="bg-slate-800/60 border border-slate-700 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-900/70 text-slate-300 text-xs uppercase">
            <tr>
              <th className="px-4 py-3 text-left">Thời gian</th>
              <th className="px-4 py-3 text-left">Người thực hiện</th>
              <th className="px-4 py-3 text-left">Bảng</th>
              <th className="px-4 py-3 text-center">Hành động</th>
              <th className="px-4 py-3 text-left">Trường thay đổi</th>
              <th className="px-4 py-3 text-right">Chi tiết</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700/60">
            {loading ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-400">
                  Đang tải...
                </td>
              </tr>
            ) : logs.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-500 italic">
                  Chưa có log thao tác nào.
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <>
                  <tr key={log.id} className="hover:bg-slate-700/30">
                    <td className="px-4 py-2.5 whitespace-nowrap text-xs">
                      {formatDateTimeVN(log.created_at)}
                    </td>
                    <td className="px-4 py-2.5 text-xs">{log.actor_email || "system"}</td>
                    <td className="px-4 py-2.5 text-xs">
                      {TABLE_LABELS[log.table_name] || log.table_name}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <span
                        className={`px-2 py-0.5 text-[10px] rounded border ${
                          ACTION_COLORS[log.action] || "bg-slate-700"
                        }`}
                      >
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-300">
                      {log.changed_fields?.length ? log.changed_fields.join(", ") : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        onClick={() => setExpandedId(expandedId === log.id ? null : log.id)}
                        className="text-xs text-sky-400 hover:underline"
                      >
                        {expandedId === log.id ? "Ẩn" : "Xem JSON"}
                      </button>
                    </td>
                  </tr>
                  {expandedId === log.id && (
                    <tr key={`${log.id}-detail`}>
                      <td colSpan={6} className="bg-slate-950 p-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
                          <div>
                            <div className="text-slate-400 mb-1">Dữ liệu cũ</div>
                            <pre className="p-2 rounded bg-slate-900 border border-slate-800 overflow-x-auto max-h-60">
                              {JSON.stringify(log.old_data, null, 2)}
                            </pre>
                          </div>
                          <div>
                            <div className="text-slate-400 mb-1">Dữ liệu mới</div>
                            <pre className="p-2 rounded bg-slate-900 border border-slate-800 overflow-x-auto max-h-60">
                              {JSON.stringify(log.new_data, null, 2)}
                            </pre>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
