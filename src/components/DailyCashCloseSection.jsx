// src/components/DailyCashCloseSection.jsx
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase.js";
import { formatVND, formatDateVN, formatLocalDate } from "../utils/formatters.js";
import { HiArrowPath, HiCheckCircle } from "react-icons/hi2";

export default function DailyCashCloseSection({
  drivers = [],
  actorName = "admin",
  initialDate = "",
  showToast,
}) {
  const [closeDate, setCloseDate] = useState(
    initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate)
      ? initialDate
      : formatLocalDate(new Date())
  );
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingDriverId, setSavingDriverId] = useState(null);

  const loadDay = useCallback(async () => {
    setLoading(true);
    try {
      const startIso = new Date(`${closeDate}T00:00:00`).toISOString();
      const endIso = new Date(`${closeDate}T23:59:59.999`).toISOString();

      const [{ data: cashPayments, error: e1 }, { data: existingRecs, error: e2 }] =
        await Promise.all([
          supabase
            .from("booking_payments")
            .select("collected_by_driver_id, collector_name, amount, payment_type")
            .eq("is_deleted", false)
            .eq("collector_type", "driver")
            .eq("method", "cash")
            .gte("paid_at", startIso)
            .lte("paid_at", endIso),
          supabase
            .from("driver_daily_reconciliations")
            .select("*")
            .eq("reconciliation_date", closeDate),
        ]);

      if (e1) throw e1;
      if (e2) throw e2;

      const map = new Map();

      (cashPayments || []).forEach((p) => {
        if (!p.collected_by_driver_id) return;
        const id = p.collected_by_driver_id;
        if (!map.has(id)) {
          const drv = drivers.find((d) => d.id === id);
          map.set(id, {
            driver_id: id,
            driver_name: drv?.full_name || p.collector_name || "Tài xế",
            expected_cash: 0,
            payment_count: 0,
            saved: null,
          });
        }
        const item = map.get(id);
        const signed = p.payment_type === "refund" ? -Number(p.amount || 0) : Number(p.amount || 0);
        item.expected_cash += signed;
        item.payment_count += 1;
      });

      (existingRecs || []).forEach((rec) => {
        const id = rec.driver_id;
        if (!map.has(id)) {
          const drv = drivers.find((d) => d.id === id);
          map.set(id, {
            driver_id: id,
            driver_name: drv?.full_name || "Tài xế",
            expected_cash: 0,
            payment_count: 0,
            saved: rec,
          });
        } else {
          map.get(id).saved = rec;
        }
      });

      const list = Array.from(map.values())
        .map((item) => ({
          ...item,
          submitted_input: item.saved
            ? String(item.saved.submitted_cash)
            : String(item.expected_cash),
          note_input: item.saved?.note || "",
        }))
        .sort((a, b) => a.driver_name.localeCompare(b.driver_name));

      setRows(list);
    } catch (err) {
      console.error("Load daily close-out error:", err);
      showToast?.(err.message || "Không tải được dữ liệu chốt tiền cuối ngày!", "error");
    } finally {
      setLoading(false);
    }
  }, [closeDate, drivers, showToast]);

  useEffect(() => {
    loadDay();
  }, [loadDay]);

  const updateRowField = (driverId, field, value) => {
    setRows((prev) =>
      prev.map((r) => (r.driver_id === driverId ? { ...r, [field]: value } : r))
    );
  };

  async function handleSaveCloseout(row) {
    const submittedCash = Math.round(Number(row.submitted_input));
    if (!Number.isFinite(submittedCash) || submittedCash < 0) {
      return showToast?.("Số tiền thực nộp không hợp lệ!", "error");
    }

    setSavingDriverId(row.driver_id);
    try {
      const { error } = await supabase
        .from("driver_daily_reconciliations")
        .upsert(
          {
            reconciliation_date: closeDate,
            driver_id: row.driver_id,
            expected_cash: row.expected_cash,
            submitted_cash: submittedCash,
            note: row.note_input?.trim() || null,
            created_by: row.saved?.created_by || actorName,
            updated_by: actorName,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "reconciliation_date,driver_id" }
        );

      if (error) throw error;

      showToast?.(
        row.saved
          ? `Đã cập nhật chốt tiền cho ${row.driver_name}!`
          : `Đã chốt tiền cuối ngày cho ${row.driver_name}!`
      );
      await loadDay();
    } catch (err) {
      showToast?.(err.message || "Chốt tiền thất bại!", "error");
    } finally {
      setSavingDriverId(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* DATE PICKER BAR */}
      <div className="bg-slate-800/60 border border-slate-700 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-slate-300 font-medium">Ngày chốt tiền mặt:</label>
          <input
            type="date"
            value={closeDate}
            onChange={(e) => setCloseDate(e.target.value)}
            className="p-2 rounded-lg bg-slate-900 border border-slate-700 text-white"
          />
          <span className="text-xs text-slate-400">({formatDateVN(closeDate)})</span>
        </div>

        <button
          type="button"
          onClick={loadDay}
          className="px-3 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs flex items-center gap-1.5"
        >
          <HiArrowPath className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          Tải lại
        </button>
      </div>

      {/* TABLE */}
      <div className="bg-slate-800/60 border border-slate-700 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-900/70 text-slate-300 text-xs uppercase">
            <tr>
              <th className="px-4 py-3 text-left">Tài xế</th>
              <th className="px-4 py-3 text-right">Phải nộp (tiền mặt)</th>
              <th className="px-4 py-3 text-right">Thực nộp (VND)</th>
              <th className="px-4 py-3 text-right">Chênh lệch</th>
              <th className="px-4 py-3 text-left">Ghi chú</th>
              <th className="px-4 py-3 text-center">Trạng thái</th>
              <th className="px-4 py-3 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700/60">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-400">
                  Đang tải dữ liệu chốt tiền ngày {formatDateVN(closeDate)}...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-500 italic">
                  Không có tài xế nào thu tiền mặt trong ngày {formatDateVN(closeDate)}.
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const submittedNum = Number(r.submitted_input || 0);
                const diff = submittedNum - r.expected_cash;
                return (
                  <tr key={r.driver_id} className="hover:bg-slate-700/30">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-white">{r.driver_name}</div>
                      <div className="text-[11px] text-slate-400">
                        {r.payment_count} khoản thu tiền mặt
                      </div>
                    </td>

                    <td className="px-4 py-3 text-right font-semibold text-sky-300 whitespace-nowrap">
                      {formatVND(r.expected_cash)}
                    </td>

                    <td className="px-4 py-3 text-right">
                      <input
                        type="number"
                        min="0"
                        value={r.submitted_input}
                        onChange={(e) =>
                          updateRowField(r.driver_id, "submitted_input", e.target.value)
                        }
                        className="w-36 p-2 rounded bg-slate-900 border border-slate-600 text-right text-white"
                      />
                    </td>

                    <td
                      className={`px-4 py-3 text-right font-bold whitespace-nowrap ${
                        diff < 0
                          ? "text-rose-400"
                          : diff > 0
                            ? "text-emerald-400"
                            : "text-slate-300"
                      }`}
                    >
                      {diff > 0 ? `+${formatVND(diff)}` : formatVND(diff)}
                    </td>

                    <td className="px-4 py-3">
                      <input
                        type="text"
                        placeholder="Ghi chú..."
                        value={r.note_input}
                        onChange={(e) =>
                          updateRowField(r.driver_id, "note_input", e.target.value)
                        }
                        className="w-full min-w-[140px] p-2 rounded bg-slate-900 border border-slate-600 text-xs text-slate-200"
                      />
                    </td>

                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      {r.saved ? (
                        <div className="inline-flex flex-col items-center">
                          <span className="px-2 py-0.5 text-[11px] rounded border bg-emerald-500/20 text-emerald-300 border-emerald-500/30 inline-flex items-center gap-1">
                            <HiCheckCircle className="w-3.5 h-3.5" /> Đã chốt
                          </span>
                          <span className="text-[10px] text-slate-400 mt-0.5">
                            Đã lưu: {formatVND(r.saved.submitted_cash)}
                          </span>
                        </div>
                      ) : (
                        <span className="px-2 py-0.5 text-[11px] rounded border bg-amber-500/15 text-amber-300 border-amber-500/30">
                          Chưa chốt
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={savingDriverId === r.driver_id}
                        onClick={() => handleSaveCloseout(r)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        {savingDriverId === r.driver_id
                          ? "Đang lưu..."
                          : r.saved
                            ? "Cập nhật"
                            : "Chốt"}
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-400">
        * Mọi lần chốt và cập nhật số tiền thực nộp đều được tự động lưu lịch sử trong{" "}
        <b>Nhật ký thao tác</b> (<code>audit_logs</code>).
      </p>
    </div>
  );
}
