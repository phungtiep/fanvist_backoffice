// src/components/BookingsListView.jsx
import { useMemo, useState } from "react";
import {
  HiBanknotes,
  HiClipboard,
  HiPencil,
  HiTrash,
  HiLockClosed,
  HiChevronUp,
  HiChevronDown,
  HiChevronLeft,
  HiChevronRight,
} from "react-icons/hi2";
import {
  formatVND,
  formatDateVN,
  formatTime24h,
  getBookingStatusMeta,
  getPaymentStatusMeta,
} from "../utils/formatters.js";

export default function BookingsListView({
  bookings = [],
  loading = false,
  getRouteName,
  getCarName,
  getDriverName,
  getVehiclePlate,
  getWarnings,
  openViewModal,
  openEditModal,
  openPaymentsModal,
  copyBooking,
  askDelete,
}) {
  const [sortDir, setSortDir] = useState("asc"); // 'asc' | 'desc'
  const [pageSize, setPageSize] = useState(20);
  const [page, setPage] = useState(1);

  const sorted = useMemo(() => {
    const arr = [...bookings];
    arr.sort((a, b) => {
      const da = String(a.date || "");
      const db = String(b.date || "");
      if (da !== db) {
        return sortDir === "asc" ? da.localeCompare(db) : db.localeCompare(da);
      }
      const ta = String(a.time || "");
      const tb = String(b.time || "");
      return sortDir === "asc" ? ta.localeCompare(tb) : tb.localeCompare(ta);
    });
    return arr;
  }, [bookings, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const pageItems = sorted.slice(startIdx, startIdx + pageSize);

  const toggleSort = () => {
    setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    setPage(1);
  };

  if (loading) {
    return (
      <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-8 text-center text-slate-400">
        <div className="w-8 h-8 border-4 border-sky-400 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        Đang tải danh sách booking...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* SORT + PAGE INFO BAR */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300 bg-slate-900/50 border border-slate-700/80 rounded-xl px-4 py-2.5">
        <div className="flex items-center gap-3 flex-wrap">
          <span>
            Hiển thị{" "}
            <b className="text-white">
              {sorted.length === 0 ? 0 : startIdx + 1}–{Math.min(startIdx + pageSize, sorted.length)}
            </b>{" "}
            / <b className="text-white">{sorted.length}</b> booking
          </span>
          <button
            type="button"
            onClick={toggleSort}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 inline-flex items-center gap-1"
          >
            Ngày đón: {sortDir === "asc" ? "Cũ → Mới" : "Mới → Cũ"}
            {sortDir === "asc" ? (
              <HiChevronUp className="w-3.5 h-3.5" />
            ) : (
              <HiChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-slate-400">Số dòng/trang:</span>
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="bg-slate-800 border border-slate-600 rounded px-2 py-1 text-xs"
          >
            <option value={20}>20</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </div>
      </div>

      {/* DESKTOP TABLE (md+) */}
      <div className="hidden md:block bg-slate-900/60 border border-slate-700 rounded-xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead className="bg-slate-950/90 text-slate-300 uppercase tracking-wider border-b border-slate-700">
              <tr>
                <th className="px-3 py-3 text-left whitespace-nowrap">Mã booking</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">
                  <button
                    type="button"
                    onClick={toggleSort}
                    className="inline-flex items-center gap-1 hover:text-white uppercase"
                  >
                    Ngày giờ đón
                    {sortDir === "asc" ? (
                      <HiChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <HiChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                </th>
                <th className="px-3 py-3 text-left">Khách</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">SĐT</th>
                <th className="px-3 py-3 text-left">Tuyến</th>
                <th className="px-3 py-3 text-left">Điểm đón / trả</th>
                <th className="px-3 py-3 text-left">Xe</th>
                <th className="px-3 py-3 text-left">Tài xế</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Tổng giá</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Đã thu</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Còn nợ</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {pageItems.length === 0 ? (
                <tr>
                  <td colSpan={13} className="px-4 py-10 text-center text-slate-500 italic text-sm">
                    Không có booking nào khớp bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                pageItems.map((b) => {
                  const statusMeta = getBookingStatusMeta(b.status);
                  const payMeta = getPaymentStatusMeta(b.payment_status);
                  const remaining = Number(b.remaining_amount ?? (b.total_price || 0));
                  const warnings = getWarnings(b);
                  const plate = getVehiclePlate(b.vehicle_id);
                  const isMulti = b.return_date && b.return_date !== b.date;

                  return (
                    <tr
                      key={b.id}
                      onClick={() => openViewModal(b)}
                      className={`hover:bg-slate-800/60 cursor-pointer transition-colors ${
                        warnings.length > 0 ? "bg-amber-500/[0.03]" : ""
                      }`}
                    >
                      <td className="px-3 py-2.5 font-mono text-sky-300 whitespace-nowrap align-top">
                        <div className="flex items-center gap-1">
                          {b.booking_code || "—"}
                          {b.is_locked && (
                            <HiLockClosed className="w-3.5 h-3.5 text-amber-300" title="Đã khóa đối soát" />
                          )}
                        </div>
                        {warnings.length > 0 && (
                          <div className="mt-1 flex flex-col gap-0.5 font-sans">
                            {warnings.map((w, i) => (
                              <span
                                key={i}
                                className={`inline-block w-fit px-1.5 py-0.5 rounded border text-[9px] font-medium ${w.className}`}
                              >
                                ⚠ {w.label}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-2.5 whitespace-nowrap align-top">
                        <div className="font-semibold text-white">
                          {formatDateVN(b.date)}
                        </div>
                        <div className="text-emerald-300 font-medium">
                          {formatTime24h(b.time)}
                        </div>
                        {isMulti && (
                          <div className="text-[10px] text-sky-300 mt-0.5">
                            → {formatDateVN(b.return_date)}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-2.5 font-medium text-slate-100 align-top max-w-[140px]">
                        <div className="truncate" title={b.full_name}>{b.full_name || "—"}</div>
                      </td>

                      <td className="px-3 py-2.5 font-mono text-slate-300 whitespace-nowrap align-top">
                        {b.phone || "—"}
                      </td>

                      <td className="px-3 py-2.5 align-top max-w-[160px]">
                        <div className="truncate font-medium" title={b.custom_route || getRouteName(b.route)}>
                          {b.custom_route || getRouteName(b.route) || "—"}
                        </div>
                      </td>

                      <td className="px-3 py-2.5 align-top max-w-[180px] text-[11px] text-slate-300">
                        <div className="truncate" title={b.pickup_place}>
                          <span className="text-slate-500">Đón:</span> {b.pickup_place || "—"}
                        </div>
                        <div className="truncate" title={b.dropoff_place}>
                          <span className="text-slate-500">Trả:</span> {b.dropoff_place || "—"}
                        </div>
                      </td>

                      <td className="px-3 py-2.5 align-top whitespace-nowrap">
                        <div>{b.custom_car_type || getCarName(b.car_type) || "—"}</div>
                        {plate && <div className="text-[10px] text-sky-300 font-mono">{plate}</div>}
                      </td>

                      <td className="px-3 py-2.5 align-top whitespace-nowrap">
                        {b.driver_id ? (
                          <span className="text-slate-200">{getDriverName(b.driver_id)}</span>
                        ) : (
                          <span className="text-amber-300 italic">Chưa gán</span>
                        )}
                      </td>

                      <td className="px-3 py-2.5 text-right font-semibold whitespace-nowrap align-top">
                        <span className={Number(b.total_price || 0) === 0 ? "text-rose-400" : "text-white"}>
                          {formatVND(b.total_price)}
                        </span>
                      </td>

                      <td className="px-3 py-2.5 text-right text-emerald-400 whitespace-nowrap align-top">
                        {formatVND(b.paid_amount)}
                      </td>

                      <td
                        className={`px-3 py-2.5 text-right font-semibold whitespace-nowrap align-top ${
                          remaining > 0
                            ? "text-rose-400"
                            : remaining < 0
                              ? "text-purple-300"
                              : "text-slate-400"
                        }`}
                      >
                        {formatVND(remaining)}
                      </td>

                      <td className="px-3 py-2.5 text-center align-top whitespace-nowrap space-y-1">
                        <div>
                          <span className={`px-2 py-0.5 rounded border text-[10px] ${statusMeta.className}`}>
                            {statusMeta.label}
                          </span>
                        </div>
                        <div>
                          <span className={`px-2 py-0.5 rounded border text-[10px] ${payMeta.className}`}>
                            {payMeta.label}
                          </span>
                        </div>
                      </td>

                      <td
                        className="px-3 py-2.5 text-right align-top whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex gap-1">
                          <button
                            onClick={() => openPaymentsModal(b.id)}
                            className="p-1.5 rounded bg-emerald-700/80 hover:bg-emerald-600 text-emerald-100"
                            title="Thu tiền / Đối soát"
                          >
                            <HiBanknotes className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => copyBooking(b)}
                            className="p-1.5 rounded bg-blue-700/70 hover:bg-blue-600 text-blue-100"
                            title="Copy thông tin"
                          >
                            <HiClipboard className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => openEditModal(b)}
                            className="p-1.5 rounded bg-slate-700 hover:bg-slate-600 text-white"
                            title="Sửa booking"
                          >
                            <HiPencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => askDelete(b.id)}
                            className="p-1.5 rounded bg-red-700/70 hover:bg-red-600 text-red-100"
                            title="Xóa booking"
                          >
                            <HiTrash className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MOBILE CARD LIST (< md) */}
      <div className="md:hidden space-y-3">
        {pageItems.length === 0 ? (
          <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-8 text-center text-slate-500 italic text-sm">
            Không có booking nào khớp bộ lọc hiện tại.
          </div>
        ) : (
          pageItems.map((b) => {
            const statusMeta = getBookingStatusMeta(b.status);
            const payMeta = getPaymentStatusMeta(b.payment_status);
            const remaining = Number(b.remaining_amount ?? (b.total_price || 0));
            const warnings = getWarnings(b);
            const plate = getVehiclePlate(b.vehicle_id);
            const isMulti = b.return_date && b.return_date !== b.date;

            return (
              <div
                key={b.id}
                onClick={() => openViewModal(b)}
                className="bg-slate-800/90 border border-slate-700 rounded-xl p-4 space-y-2 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-mono text-xs text-sky-300 flex items-center gap-1">
                    {b.booking_code || "—"}
                    {b.is_locked && <HiLockClosed className="w-3.5 h-3.5 text-amber-300" />}
                  </span>
                  <div className="flex gap-1">
                    <span className={`px-1.5 py-0.5 text-[10px] rounded border ${statusMeta.className}`}>
                      {statusMeta.label}
                    </span>
                    <span className={`px-1.5 py-0.5 text-[10px] rounded border ${payMeta.className}`}>
                      {payMeta.label}
                    </span>
                  </div>
                </div>

                {warnings.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {warnings.map((w, i) => (
                      <span key={i} className={`px-1.5 py-0.5 rounded border text-[10px] ${w.className}`}>
                        ⚠ {w.label}
                      </span>
                    ))}
                  </div>
                )}

                <div className="font-semibold text-base text-white">
                  {b.full_name || "—"}{" "}
                  <span className="text-xs font-mono font-normal text-slate-300">
                    • {b.phone || "—"}
                  </span>
                </div>

                <div className="text-xs text-slate-300 space-y-0.5">
                  <div>
                    📅 <b>{formatDateVN(b.date)}</b> {formatTime24h(b.time)}
                    {isMulti ? ` → ${formatDateVN(b.return_date)}` : ""}
                  </div>
                  <div>🚗 {b.custom_route || getRouteName(b.route) || "—"}</div>
                  <div className="text-slate-400">
                    Đón: {b.pickup_place || "—"} → Trả: {b.dropoff_place || "—"}
                  </div>
                  <div>
                    🚘 {b.custom_car_type || getCarName(b.car_type) || "—"}
                    {plate ? ` (${plate})` : ""} • TX:{" "}
                    {b.driver_id ? getDriverName(b.driver_id) : "Chưa gán"}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-700 text-xs">
                  <div>
                    <div className="text-slate-400 text-[10px]">Tổng giá</div>
                    <div className={`font-bold ${Number(b.total_price || 0) === 0 ? "text-rose-400" : "text-white"}`}>
                      {formatVND(b.total_price)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 text-[10px]">Đã thu</div>
                    <div className="font-bold text-emerald-400">{formatVND(b.paid_amount)}</div>
                  </div>
                  <div>
                    <div className="text-slate-400 text-[10px]">Còn nợ</div>
                    <div className={`font-bold ${remaining > 0 ? "text-rose-400" : "text-slate-400"}`}>
                      {formatVND(remaining)}
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1" onClick={(e) => e.stopPropagation()}>
                  <button
                    onClick={() => openPaymentsModal(b.id)}
                    className="p-2 rounded bg-emerald-700/70 hover:bg-emerald-600 text-emerald-100"
                    title="Thu tiền"
                  >
                    <HiBanknotes className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => copyBooking(b)}
                    className="p-2 rounded bg-blue-700/70 hover:bg-blue-600 text-blue-100"
                    title="Copy"
                  >
                    <HiClipboard className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => openEditModal(b)}
                    className="p-2 rounded bg-slate-700 hover:bg-slate-600"
                    title="Sửa"
                  >
                    <HiPencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => askDelete(b.id)}
                    className="p-2 rounded bg-red-700/70 hover:bg-red-600 text-red-100"
                    title="Xóa"
                  >
                    <HiTrash className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* PAGINATION */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 pt-2 text-sm">
          <button
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 disabled:opacity-40 inline-flex items-center gap-1"
          >
            <HiChevronLeft className="w-4 h-4" /> Trước
          </button>
          <span className="px-3 py-1.5 text-slate-300">
            Trang <b className="text-white">{safePage}</b> / {totalPages}
          </span>
          <button
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 disabled:opacity-40 inline-flex items-center gap-1"
          >
            Sau <HiChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
