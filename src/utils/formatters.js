// src/utils/formatters.js

export function formatVND(value) {
  const num = Number(value) || 0;
  return `${num.toLocaleString("vi-VN")} đ`;
}

export function formatNumberVN(value) {
  const num = Number(value) || 0;
  return num.toLocaleString("vi-VN");
}

export function normalizePhone(value) {
  return String(value ?? "").replace(/\s+/g, "");
}

export function formatDateVN(dateStr) {
  if (!dateStr) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split("-");
    return `${d}/${m}/${y}`;
  }
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  return `${String(d.getDate()).padStart(2, "0")}/${String(
    d.getMonth() + 1
  ).padStart(2, "0")}/${d.getFullYear()}`;
}

export function formatDateTimeVN(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return "—";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${dd}/${mm}/${yyyy} ${hh}:${mi}`;
}

export function toLocalDateTimeInput(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function formatLocalDate(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}`;
}

/**
 * Chuẩn hóa giờ về định dạng 24h (HH:mm).
 * Hỗ trợ cả "16:00", "16:00:00", "4:00PM", "4:00 PM", "12:15 AM".
 */
export function formatTime24h(timeStr) {
  if (!timeStr) return "—";
  const s = String(timeStr).trim();
  if (!s) return "—";

  const ampmMatch = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  if (ampmMatch) {
    let hh = Number(ampmMatch[1]);
    const mm = ampmMatch[2];
    const period = ampmMatch[3].toUpperCase();
    if (period === "AM") {
      if (hh === 12) hh = 0;
    } else if (hh < 12) {
      hh += 12;
    }
    hh = Math.min(23, Math.max(0, hh));
    return `${String(hh).padStart(2, "0")}:${mm}`;
  }

  const match = s.match(/^(\d{1,2}):(\d{2})/);
  if (match) {
    const hh = String(Math.min(23, Math.max(0, Number(match[1])))).padStart(2, "0");
    return `${hh}:${match[2]}`;
  }
  return s;
}

export const BOOKING_STATUS_META = {
  new: { label: "Mới", className: "bg-sky-500/20 text-sky-300 border-sky-500/30" },
  confirmed: { label: "Đã xác nhận", className: "bg-indigo-500/20 text-indigo-300 border-indigo-500/30" },
  completed: { label: "Hoàn thành", className: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30" },
  cancelled: { label: "Đã hủy", className: "bg-rose-500/20 text-rose-300 border-rose-500/30" },
};

export const PAYMENT_STATUS_META = {
  unpaid: { label: "Chưa thu", className: "bg-rose-500/20 text-rose-300 border-rose-500/30" },
  partial: { label: "Thu một phần", className: "bg-amber-500/20 text-amber-300 border-amber-500/30" },
  paid: { label: "Đã thu đủ", className: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30" },
  overpaid: { label: "Thu dư", className: "bg-purple-500/20 text-purple-300 border-purple-500/30" },
};

export const PAYMENT_METHOD_LABELS = {
  cash: "Tiền mặt",
  transfer: "Chuyển khoản",
  card: "Thẻ",
};

export const PAYMENT_TYPE_LABELS = {
  deposit: "Tiền cọc",
  payment: "Thu tiền",
  refund: "Hoàn tiền",
};

export const COLLECTOR_TYPE_LABELS = {
  driver: "Tài xế",
  office: "Văn phòng",
};

export const AUDIT_ACTION_LABELS = {
  insert: "Thêm khoản thu",
  update: "Sửa khoản thu",
  soft_delete: "Xóa khoản thu",
  reconcile: "Đã đối soát",
  unreconcile: "Bỏ đối soát",
  lock: "Khóa chuyến",
  unlock: "Mở khóa chuyến",
};

export function getBookingStatusMeta(status) {
  return BOOKING_STATUS_META[status] || BOOKING_STATUS_META.new;
}

export function getPaymentStatusMeta(status) {
  return PAYMENT_STATUS_META[status] || PAYMENT_STATUS_META.unpaid;
}
