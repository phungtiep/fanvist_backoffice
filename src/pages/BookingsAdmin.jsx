// src/pages/BookingsAdmin.jsx
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "../lib/supabase.js";
import {
  HiTrash,
  HiPencil,
  HiPlus,
  HiChevronLeft,
  HiChevronRight,
  HiClipboard,
  HiBanknotes,
  HiLockClosed,
  HiCalendarDays,
  HiListBullet,
} from "react-icons/hi2";
import BookingPaymentsModal from "../components/BookingPaymentsModal.jsx";
import BookingsListView from "../components/BookingsListView.jsx";
import {
  formatVND,
  formatDateVN,
  formatTime24h,
  formatLocalDate,
  normalizePhone,
  getBookingStatusMeta,
  getPaymentStatusMeta,
} from "../utils/formatters.js";
import { exportToExcel, exportToPrintablePDF } from "../utils/exporters.js";

const VIEW_MODE_KEY = "fanvist_bookings_view_mode";

function parseISODateSafe(str) {
  if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(String(str))) return null;
  const [y, m, d] = String(str).split("-").map(Number);
  return new Date(y, m - 1, d);
}

function getMonthRange(date) {
  const y = date.getFullYear();
  const m = date.getMonth();
  return { start: new Date(y, m, 1), end: new Date(y, m + 1, 0) };
}

function buildCalendarDays(date) {
  const { start, end } = getMonthRange(date);
  const days = [];
  const firstDay = start.getDay(); // 0=CN
  for (let i = 0; i < firstDay; i++) days.push(null);
  for (let d = 1; d <= end.getDate(); d++) {
    days.push(new Date(start.getFullYear(), start.getMonth(), d));
  }
  return days;
}

/* =========================================================================
   MAIN COMPONENT — BOOKINGS ADMIN (CALENDAR + LIST VIEW)
=========================================================================== */

export default function BookingsAdmin() {
  const now = new Date();
  const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);

  const defaultFrom = formatLocalDate(firstOfMonth);
  const defaultTo = formatLocalDate(lastOfMonth);

  const [searchParams, setSearchParams] = useSearchParams();
  const paramView = searchParams.get("view");
  const paramFrom = searchParams.get("from");
  const paramTo = searchParams.get("to");
  const paramDriver = searchParams.get("driver");
  const paramStatus = searchParams.get("status");
  const paramPayment = searchParams.get("payment");
  const paramZero = searchParams.get("zero");

  // Ghi nhớ chế độ xem lần trước của người dùng (ưu tiên ?view=... nếu đi từ cảnh báo)
  const [viewMode, setViewMode] = useState(() => {
    if (paramView === "list" || paramView === "calendar") return paramView;
    try {
      const saved = localStorage.getItem(VIEW_MODE_KEY);
      return saved === "list" || saved === "calendar" ? saved : "calendar";
    } catch {
      return "calendar";
    }
  });

  const changeViewMode = (mode) => {
    setViewMode(mode);
    try {
      localStorage.setItem(VIEW_MODE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  const [currentMonth, setCurrentMonth] = useState(() => {
    const parsed = parseISODateSafe(paramFrom);
    return parsed ? new Date(parsed.getFullYear(), parsed.getMonth(), 1) : firstOfMonth;
  });

  // Dữ liệu
  const [bookings, setBookings] = useState([]);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);

  // Bộ lọc dùng chung cho cả 2 chế độ (khởi tạo từ URL nếu có)
  const [search, setSearch] = useState("");
  const [filterDriver, setFilterDriver] = useState(paramDriver || "");
  const [filterRoute, setFilterRoute] = useState("");
  const [filterStatus, setFilterStatus] = useState(paramStatus || "");
  const [filterPayment, setFilterPayment] = useState(paramPayment || "");
  const [filterZeroPrice, setFilterZeroPrice] = useState(paramZero === "1");
  const [fromDate, setFromDate] = useState(paramFrom !== null ? paramFrom : defaultFrom);
  const [toDate, setToDate] = useState(paramTo !== null ? paramTo : defaultTo);

  // UI state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState("view");
  const [form, setForm] = useState(null);
  const [loadingPage, setLoadingPage] = useState(true);
  const [loadingSave, setLoadingSave] = useState(false);
  const [loadingDelete, setLoadingDelete] = useState(false);
  const [toast, setToast] = useState(null);

  const [drivers, setDrivers] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [cars, setCars] = useState([]);

  const [confirmDelete, setConfirmDelete] = useState({ show: false, id: null });
  const [paymentModalBookingId, setPaymentModalBookingId] = useState(null);

  function showToast(message, type = "success") {
    setToast({ message, type });
    setTimeout(() => setToast(null), 2500);
  }

  /* =========================================================================
     HELPERS
  ========================================================================= */

  function rowToForm(row) {
    return {
      id: row.id,
      booking_code: row.booking_code ?? "",
      status: row.status ?? "new",
      full_name: row.full_name ?? "",
      phone: row.phone ?? "",
      email: row.email ?? "",
      route: row.route ?? "",
      custom_route: row.custom_route ?? "",
      car_type: row.car_type ?? "",
      custom_car_type: row.custom_car_type ?? "",
      customer_id: row.customer_id ?? null,
      pickup_place: row.pickup_place ?? "",
      dropoff_place: row.dropoff_place ?? "",
      date: row.date ?? "",
      time: row.time ?? "",
      round_trip: row.round_trip ?? false,
      return_date: row.return_date ?? "",
      return_time: row.return_time ?? "",
      note: row.note ?? "",
      adult_count: row.adult_count ?? 0,
      child_count: row.child_count ?? 0,
      total_price: row.total_price ?? 0,
      deposit_amount: row.deposit_amount ?? 0,
      paid_amount: row.paid_amount ?? 0,
      remaining_amount: row.remaining_amount ?? (row.total_price ?? 0),
      payment_status: row.payment_status ?? "unpaid",
      is_locked: row.is_locked ?? false,
      initial_deposit: 0,
      initial_deposit_method: "transfer",
      driver_id: row.driver_id ?? "",
      vehicle_id: row.vehicle_id ?? "",
    };
  }

  const getRouteName = (code) => {
    const route = routes.find((r) => r.code === code);
    return route ? route.name : code || "";
  };

  const getCarName = (code) => {
    const car = cars.find((c) => c.code === code);
    return car ? car.name_vi : code || "";
  };

  const getDriverName = (id) =>
    drivers.find((d) => d.id === id)?.full_name || "Chưa gán TX";

  const getVehiclePlate = (id) =>
    vehicles.find((v) => v.id === id)?.plate_number || "";

  // Cảnh báo: giá 0đ, chưa gán tài xế, chưa thu đủ sau khi hoàn thành
  function getWarnings(b) {
    const list = [];
    const total = Number(b.total_price || 0);
    const remaining = Number(b.remaining_amount ?? total);

    if (total === 0) {
      list.push({
        label: "Giá 0đ",
        className: "bg-rose-500/20 text-rose-300 border-rose-500/40",
      });
    }
    if (!b.driver_id && b.status !== "cancelled") {
      list.push({
        label: "Chưa gán TX",
        className: "bg-amber-500/20 text-amber-300 border-amber-500/40",
      });
    }
    if (b.status === "completed" && remaining > 0) {
      list.push({
        label: "HT chưa thu đủ",
        className: "bg-orange-500/20 text-orange-300 border-orange-500/40",
      });
    }
    return list;
  }

  // Multi-day safe expander (chống lỗi ngày không đúng chuẩn ISO)
  function expandDates(b) {
    const start = parseISODateSafe(b.date);
    if (!start) return [];
    const endRaw = parseISODateSafe(b.return_date);
    const end = endRaw && endRaw >= start ? endRaw : start;
    const arr = [];
    const cur = new Date(start);
    let guard = 0;
    while (cur <= end && guard < 60) {
      arr.push(formatLocalDate(cur));
      cur.setDate(cur.getDate() + 1);
      guard += 1;
    }
    return arr;
  }

  /* =========================================================================
     COPY BOOKING INFO
  ========================================================================= */
  function formatBookingText(b, routeName, carName) {
    const remaining = b.remaining_amount ?? (b.total_price || 0);
    return `📌 Thông tin đặt xe ${b.booking_code ? `(${b.booking_code})` : "mới"}
———————————————
👤 Họ tên: ${b.full_name}
📞 SĐT: ${b.phone}
📧 Email: ${b.email || "—"}
🚗 Tuyến: ${b.custom_route || routeName}
🚘 Loại xe: ${b.custom_car_type || carName}
📍 Điểm đón: ${b.pickup_place || "—"}
🏁 Điểm trả: ${b.dropoff_place || "—"}
📅 Ngày đi: ${formatDateVN(b.date)}
⏰ Giờ đi: ${formatTime24h(b.time)}
📝 Ghi chú: ${b.note || "—"}
🤑 Tổng tiền: ${formatVND(b.total_price)}
✅ Đã thu: ${formatVND(b.paid_amount)} • Còn nợ: ${formatVND(remaining)}
———————————————`;
  }

  function copyBooking(b) {
    const text = formatBookingText(b, getRouteName(b.route), getCarName(b.car_type));
    navigator.clipboard.writeText(text);
    showToast("Đã copy thông tin booking!");
  }

  /* =========================================================================
     LOADERS
  ========================================================================= */

  const load = useCallback(async () => {
    setLoadingPage(true);
    try {
      let query = supabase.from("bookings").select("*");

      if (search.trim()) {
        const s = search.trim();
        const sPhone = normalizePhone(s);
        query = query.or(
          `full_name.ilike.%${s}%,phone.ilike.%${sPhone}%,booking_code.ilike.%${s}%`
        );
      }
      if (filterDriver) {
        if (filterDriver === "__unassigned__") query = query.is("driver_id", null);
        else query = query.eq("driver_id", filterDriver);
      }
      if (filterRoute) {
        query = query.eq("route", filterRoute);
      }
      if (filterStatus) {
        if (filterStatus === "__not_cancelled__") query = query.neq("status", "cancelled");
        else query = query.eq("status", filterStatus);
      }
      if (filterZeroPrice) {
        query = query.or("total_price.is.null,total_price.eq.0");
      }
      if (filterPayment) {
        if (filterPayment === "__owing__") {
          query = query.in("payment_status", ["unpaid", "partial"]).gt("remaining_amount", 0);
        } else {
          query = query.eq("payment_status", filterPayment);
        }
      }
      if (toDate) {
        query = query.lte("date", toDate);
      }

      const { data, error } = await query
        .order("date", { ascending: true })
        .order("time", { ascending: true });
      if (error) throw error;

      const filtered = (data || []).filter((b) => {
        if (filterPayment === "__owing__") {
          const rem = Number(b.remaining_amount ?? (b.total_price || 0));
          if (rem <= 0) return false;
        }
        if (!fromDate && !toDate) return true;
        const start = b.date || "";
        const end = b.return_date ? b.return_date : start;
        if (fromDate && end < fromDate) return false;
        if (toDate && start > toDate) return false;
        return true;
      });

      setBookings(filtered);
    } catch (err) {
      console.error("Load bookings error:", err);
      showToast(err.message || "Không tải được danh sách booking!", "error");
    } finally {
      setLoadingPage(false);
      setHasLoadedOnce(true);
    }
  }, [search, filterDriver, filterRoute, filterStatus, filterPayment, filterZeroPrice, fromDate, toDate]);

  async function loadRefs() {
    const [{ data: d }, { data: v }, { data: r }, { data: c }] = await Promise.all([
      supabase.from("drivers").select("*").order("full_name"),
      supabase.from("vehicles").select("*").order("plate_number"),
      supabase.from("routes").select("code,name").order("name"),
      supabase.from("cars").select("id, code, name_vi, seat_count, base_price").order("seat_count"),
    ]);
    setDrivers(d || []);
    setVehicles(v || []);
    setRoutes(r || []);
    setCars(c || []);
  }

  useEffect(() => {
    loadRefs();
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    document.body.style.overflow = modalOpen ? "hidden" : "auto";
    return () => {
      document.body.style.overflow = "auto";
    };
  }, [modalOpen]);

  /* =========================================================================
     ACTIONS
  ========================================================================= */

  const resetFilters = () => {
    setSearch("");
    setFilterDriver("");
    setFilterRoute("");
    setFilterStatus("");
    setFilterPayment("");
    setFilterZeroPrice(false);
    const first = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1);
    const last = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0);
    setFromDate(formatLocalDate(first));
    setToDate(formatLocalDate(last));
    setSearchParams({}, { replace: true });
  };

  const askDelete = (id) => setConfirmDelete({ show: true, id });

  const handleConfirmDelete = async () => {
    if (!confirmDelete.id) return;
    setLoadingDelete(true);
    const { error } = await supabase.rpc("delete_booking_cascade", {
      p_booking_id: confirmDelete.id,
    });
    setLoadingDelete(false);
    setConfirmDelete({ show: false, id: null });

    if (error) return showToast(error.message || "Không thể xóa booking!", "error");
    showToast("Đã xóa booking!", "success");
    load();
  };

  const handleSave = async () => {
    if (!form) return;
    if (!form.date) return showToast("Vui lòng chọn ngày đi!", "error");

    setLoadingSave(true);
    const cleanPhone = normalizePhone(form.phone);
    let customerId = form.customer_id || null;

    if (cleanPhone) {
      const { data: custData } = await supabase
        .from("customers")
        .upsert(
          {
            full_name: form.full_name?.trim() || "Khách hàng",
            phone: cleanPhone,
            email: form.email?.trim() || null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "phone" }
        )
        .select("id")
        .maybeSingle();
      if (custData?.id) customerId = custData.id;
    }

    const payload = {
      full_name: form.full_name,
      phone: cleanPhone,
      email: form.email,
      customer_id: customerId,
      route: form.route,
      custom_route: form.custom_route?.trim() || null,
      car_type: form.car_type,
      custom_car_type: form.custom_car_type?.trim() || null,
      pickup_place: form.pickup_place,
      dropoff_place: form.dropoff_place,
      date: form.date,
      time: form.time,
      round_trip: Boolean(form.round_trip),
      return_date: form.return_date || null,
      return_time: form.return_time || null,
      note: form.note,
      adult_count: Number(form.adult_count) || 0,
      child_count: Number(form.child_count) || 0,
      total_price: Number(form.total_price) || 0,
      status: form.status || "new",
      driver_id: form.driver_id || null,
      vehicle_id: form.vehicle_id || null,
    };

    let error;
    let createdBookingId = null;
    if (modalMode === "add") {
      const res = await supabase.from("bookings").insert(payload).select("id").single();
      error = res.error;
      createdBookingId = res.data?.id || null;

      const initDep = Math.round(Number(form.initial_deposit) || 0);
      if (!error && createdBookingId && initDep > 0) {
        const { error: depErr } = await supabase.from("booking_payments").insert({
          booking_id: createdBookingId,
          payment_type: "deposit",
          amount: initDep,
          method: form.initial_deposit_method || "transfer",
          collector_type: "office",
          collector_name: "Văn phòng",
          note: "Tiền cọc lúc tạo booking",
          source: "admin",
        });
        if (depErr) {
          showToast(`Đã tạo booking nhưng lỗi ghi cọc: ${depErr.message}`, "error");
        }
      }
    } else {
      const res = await supabase.from("bookings").update(payload).eq("id", form.id);
      error = res.error;
    }

    setLoadingSave(false);
    if (error) return showToast(error.message || "Lưu thất bại!", "error");
    showToast("Lưu thành công!", "success");
    setModalOpen(false);
    load();
  };

  /* =========================================================================
     EXPORTS (Excel & PDF — tôn trọng đúng bộ lọc & định dạng dd/mm/yyyy + 24h)
  ========================================================================= */

  const handleExportExcel = () => {
    try {
      exportToExcel(
        bookings.map((b) => ({
          "Mã Booking": b.booking_code || "",
          "Ngày đón": formatDateVN(b.date),
          "Giờ đón": formatTime24h(b.time),
          "Ngày về": b.return_date ? formatDateVN(b.return_date) : "",
          "Khách hàng": b.full_name || "",
          "SĐT": b.phone || "",
          "Tuyến": b.custom_route || getRouteName(b.route),
          "Điểm đón": b.pickup_place || "",
          "Điểm trả": b.dropoff_place || "",
          "Loại xe": b.custom_car_type || getCarName(b.car_type),
          "Biển số": getVehiclePlate(b.vehicle_id),
          "Tài xế": b.driver_id ? getDriverName(b.driver_id) : "Chưa gán",
          "Tổng giá": Number(b.total_price || 0),
          "Đã thu": Number(b.paid_amount || 0),
          "Còn nợ": Number(b.remaining_amount ?? (b.total_price || 0)),
          "Trạng thái chuyến": getBookingStatusMeta(b.status).label,
          "Thanh toán": getPaymentStatusMeta(b.payment_status).label,
          "Cảnh báo": getWarnings(b).map((w) => w.label).join(", "),
          "Ghi chú": b.note || "",
        })),
        `bookings-${fromDate || "all"}-${toDate || "all"}`,
        "Bookings"
      );
      showToast("Đã xuất file Excel!");
    } catch (e) {
      showToast(e.message, "error");
    }
  };

  const handleExportPDF = () => {
    try {
      exportToPrintablePDF({
        title: `Danh sách Booking (${formatDateVN(fromDate)} – ${formatDateVN(toDate)})`,
        subtitle: `Tổng số: ${bookings.length} chuyến`,
        columns: [
          { key: "code", label: "Mã" },
          { key: "datetime", label: "Ngày giờ đón" },
          { key: "customer", label: "Khách / SĐT" },
          { key: "route", label: "Tuyến" },
          { key: "driver", label: "Tài xế" },
          { key: "total", label: "Tổng giá", align: "right" },
          { key: "debt", label: "Còn nợ", align: "right" },
          { key: "status", label: "Trạng thái" },
        ],
        rows: bookings.map((b) => ({
          code: b.booking_code || "—",
          datetime: `${formatDateVN(b.date)} ${formatTime24h(b.time)}`,
          customer: `${b.full_name || ""} (${b.phone || ""})`,
          route: b.custom_route || getRouteName(b.route),
          driver: b.driver_id ? getDriverName(b.driver_id) : "Chưa gán",
          total: formatVND(b.total_price),
          debt: formatVND(b.remaining_amount ?? b.total_price),
          status: `${getBookingStatusMeta(b.status).label} / ${getPaymentStatusMeta(b.payment_status).label}`,
        })),
      });
    } catch (e) {
      showToast(e.message, "error");
    }
  };

  /* =========================================================================
     CALENDAR & KPI DATA
  ========================================================================= */

  const stats = useMemo(() => {
    const totalPrice = bookings.reduce((s, b) => s + Number(b.total_price || 0), 0);
    const totalPaid = bookings.reduce((s, b) => s + Number(b.paid_amount || 0), 0);
    const totalDebt = bookings.reduce(
      (s, b) => s + Math.max(Number(b.remaining_amount ?? (b.total_price || 0)), 0),
      0
    );
    const zeroPriceCount = bookings.filter((b) => Number(b.total_price || 0) === 0).length;
    const unassignedCount = bookings.filter(
      (b) => !b.driver_id && b.status !== "cancelled"
    ).length;
    const owingCount = bookings.filter((b) => {
      const rem = Number(b.remaining_amount ?? (b.total_price || 0));
      return (
        rem > 0 &&
        (b.payment_status === "unpaid" || b.payment_status === "partial" || !b.payment_status)
      );
    }).length;
    const completedUnpaidCount = bookings.filter(
      (b) => b.status === "completed" && Number(b.remaining_amount ?? (b.total_price || 0)) > 0
    ).length;
    return {
      count: bookings.length,
      totalPrice,
      totalPaid,
      totalDebt,
      zeroPriceCount,
      unassignedCount,
      owingCount,
      completedUnpaidCount,
    };
  }, [bookings]);

  const todayStr = formatLocalDate(new Date());
  const days = useMemo(() => buildCalendarDays(currentMonth), [currentMonth]);

  const bookingsByDate = useMemo(() => {
    const map = {};
    bookings.forEach((b) => {
      const dayList = expandDates(b);
      dayList.forEach((dayStr, index) => {
        if (!map[dayStr]) map[dayStr] = [];
        map[dayStr].push({
          ...b,
          isStart: index === 0,
          isEnd: index === dayList.length - 1,
          dayIndex: index + 1,
          totalDays: dayList.length,
          multi: dayList.length > 1,
        });
      });
    });
    return map;
  }, [bookings]);

  // Dùng cho accordion mobile ở chế độ Lịch tháng
  const groupedMobileCalendar = useMemo(() => {
    return Object.entries(bookingsByDate)
      .filter(([d]) => (!fromDate || d >= fromDate) && (!toDate || d <= toDate))
      .sort(([a], [b]) => a.localeCompare(b));
  }, [bookingsByDate, fromDate, toDate]);

  const monthLabel = currentMonth.toLocaleDateString("vi-VN", {
    month: "long",
    year: "numeric",
  });

  const shiftMonth = (delta) => {
    const next = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + delta, 1);
    const last = new Date(next.getFullYear(), next.getMonth() + 1, 0);
    setCurrentMonth(next);
    setFromDate(formatLocalDate(next));
    setToDate(formatLocalDate(last));
  };

  const openAdd = () => {
    setForm(rowToForm({}));
    setModalMode("add");
    setModalOpen(true);
  };

  const openViewModal = (b) => {
    setForm(rowToForm(b));
    setModalMode("view");
    setModalOpen(true);
  };

  const openEditModal = (b) => {
    setForm(rowToForm(b));
    setModalMode("edit");
    setModalOpen(true);
  };

  const isLoading = loadingPage || !hasLoadedOnce;

  /* =========================================================================
     RENDER
  ========================================================================= */

  return (
    <div className="p-4 sm:p-6 text-slate-200 space-y-4 relative">
      {/* HEADER + VIEW TOGGLE */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Quản lý Booking</h1>
          <p className="text-xs text-slate-400">
            Chuyển đổi linh hoạt giữa Lịch tháng và Danh sách — dùng chung bộ lọc
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* VIEW TOGGLE */}
          <div className="inline-flex bg-slate-900 border border-slate-700 rounded-xl p-1">
            <button
              type="button"
              onClick={() => changeViewMode("calendar")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                viewMode === "calendar"
                  ? "bg-blue-600 text-white shadow"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <HiCalendarDays className="w-4 h-4" />
              Lịch tháng
            </button>
            <button
              type="button"
              onClick={() => changeViewMode("list")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                viewMode === "list"
                  ? "bg-blue-600 text-white shadow"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <HiListBullet className="w-4 h-4" />
              Danh sách
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={isLoading || bookings.length === 0}
            className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-medium text-white"
          >
            Xuất Excel
          </button>
          <button
            type="button"
            onClick={handleExportPDF}
            disabled={isLoading || bookings.length === 0}
            className="px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-medium text-white"
          >
            Xuất PDF
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white inline-flex items-center gap-1"
          >
            <HiPlus className="w-4 h-4" /> Thêm Booking
          </button>
        </div>
      </div>

      {/* SUMMARY STRIP (KHÔNG HIỆN 0Đ SAI KHI ĐANG TẢI) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        <KpiMini
          label="Số chuyến"
          value={isLoading ? "—" : `${stats.count} chuyến`}
          color="text-white"
        />
        <KpiMini
          label="Tổng giá"
          value={isLoading ? "—" : formatVND(stats.totalPrice)}
          color="text-sky-300"
        />
        <KpiMini
          label="Đã thu"
          value={isLoading ? "—" : formatVND(stats.totalPaid)}
          color="text-emerald-400"
        />
        <KpiMini
          label="Còn nợ"
          value={isLoading ? "—" : formatVND(stats.totalDebt)}
          color={stats.totalDebt > 0 ? "text-rose-400" : "text-emerald-300"}
        />
      </div>

      {/* WARNING SUMMARY STRIP */}
      {!isLoading &&
        (stats.zeroPriceCount > 0 ||
          stats.unassignedCount > 0 ||
          stats.owingCount > 0 ||
          stats.completedUnpaidCount > 0 ||
          filterPayment === "__owing__") && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {stats.zeroPriceCount > 0 && (
              <button
                type="button"
                onClick={() => setFilterZeroPrice((prev) => !prev)}
                className={`px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                  filterZeroPrice
                    ? "bg-rose-500/30 text-rose-100 border-rose-400 ring-2 ring-rose-400/40 font-semibold"
                    : "bg-rose-500/15 text-rose-300 border-rose-500/30 hover:bg-rose-500/25"
                }`}
              >
                ⚠ {stats.zeroPriceCount} booking giá 0đ
                {filterZeroPrice ? " (đang lọc • bấm để bỏ)" : ""}
              </button>
            )}
            {stats.unassignedCount > 0 && (
              <span className="px-2.5 py-1 rounded-lg border bg-amber-500/15 text-amber-300 border-amber-500/30">
                ⚠ {stats.unassignedCount} booking chưa gán tài xế
              </span>
            )}
            {(stats.owingCount > 0 || filterPayment === "__owing__") && (
              <button
                type="button"
                onClick={() =>
                  setFilterPayment((prev) => (prev === "__owing__" ? "" : "__owing__"))
                }
                title={
                  filterPayment === "__owing__"
                    ? "Bấm để bỏ lọc chưa thu đủ"
                    : "Bấm để lọc các booking còn nợ > 0"
                }
                className={`px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                  filterPayment === "__owing__"
                    ? "bg-orange-500/30 text-orange-100 border-orange-400 ring-2 ring-orange-400/40 font-semibold"
                    : "bg-orange-500/15 text-orange-300 border-orange-500/30 hover:bg-orange-500/25"
                }`}
              >
                ⚠ {stats.owingCount} booking chưa thu đủ
                {filterPayment === "__owing__" ? " (đang lọc • bấm để bỏ)" : ""}
              </button>
            )}
            {stats.completedUnpaidCount > 0 && (
              <span className="px-2.5 py-1 rounded-lg border bg-red-500/15 text-red-300 border-red-500/30">
                ⚠ {stats.completedUnpaidCount} booking hoàn thành chưa thu đủ
              </span>
            )}
          </div>
        )}

      {/* SHARED FILTER BAR */}
      <div className="bg-slate-800/60 border border-slate-700 rounded-xl p-3 space-y-3 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <input
            placeholder="Tìm tên khách, SĐT, mã booking..."
            className="bg-slate-900 border border-slate-700 focus:border-blue-500 rounded-lg px-3 py-2 text-slate-100 placeholder:text-slate-400 outline-none"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-lg px-2 py-2"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                if (e.target.value) {
                  const d = parseISODateSafe(e.target.value);
                  if (d) setCurrentMonth(new Date(d.getFullYear(), d.getMonth(), 1));
                }
              }}
              title="Từ ngày"
            />
            <span className="text-slate-500">→</span>
            <input
              type="date"
              className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-lg px-2 py-2"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              title="Đến ngày"
            />
          </div>

          <select
            className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2"
            value={filterDriver}
            onChange={(e) => setFilterDriver(e.target.value)}
          >
            <option value="">Tất cả tài xế</option>
            <option value="__unassigned__">⚠ Chưa gán tài xế</option>
            {drivers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.full_name}
              </option>
            ))}
          </select>

          <select
            className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2"
            value={filterRoute}
            onChange={(e) => setFilterRoute(e.target.value)}
          >
            <option value="">Tất cả tuyến đường</option>
            {routes.map((r) => (
              <option key={r.code} value={r.code}>
                {r.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <select
              className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
            >
              <option value="">Tất cả trạng thái chuyến</option>
              <option value="__not_cancelled__">Chưa hủy (Tất cả trừ Đã hủy)</option>
              <option value="new">Mới (New)</option>
              <option value="confirmed">Đã xác nhận (Confirmed)</option>
              <option value="completed">Hoàn thành (Completed)</option>
              <option value="cancelled">Đã hủy (Cancelled)</option>
            </select>

            <select
              className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5"
              value={filterPayment}
              onChange={(e) => setFilterPayment(e.target.value)}
            >
              <option value="">Tất cả thanh toán</option>
              <option value="__owing__">⚠ Chưa thu đủ (còn nợ &gt; 0)</option>
              <option value="unpaid">Chưa thu</option>
              <option value="partial">Thu một phần</option>
              <option value="paid">Đã thu đủ</option>
              <option value="overpaid">Thu dư</option>
            </select>

            <button
              type="button"
              onClick={resetFilters}
              className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200"
            >
              Xóa bộ lọc
            </button>
          </div>

          {/* MONTH NAVIGATOR */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="p-1.5 rounded-lg bg-slate-700 hover:bg-slate-600"
              title="Tháng trước"
            >
              <HiChevronLeft className="w-4 h-4" />
            </button>
            <div className="text-sm font-semibold min-w-[130px] text-center capitalize">
              {monthLabel}
            </div>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="p-1.5 rounded-lg bg-slate-700 hover:bg-slate-600"
              title="Tháng sau"
            >
              <HiChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* =====================================================================
          MODE 1: LIST VIEW
      ===================================================================== */}
      {viewMode === "list" && (
        <BookingsListView
          bookings={bookings}
          loading={isLoading}
          getRouteName={getRouteName}
          getCarName={getCarName}
          getDriverName={getDriverName}
          getVehiclePlate={getVehiclePlate}
          getWarnings={getWarnings}
          openViewModal={openViewModal}
          openEditModal={openEditModal}
          openPaymentsModal={(id) => setPaymentModalBookingId(id)}
          copyBooking={copyBooking}
          askDelete={askDelete}
        />
      )}

      {/* =====================================================================
          MODE 2: CALENDAR VIEW
      ===================================================================== */}
      {viewMode === "calendar" && (
        <>
          {/* MOBILE ACCORDION CALENDAR */}
          <div className="md:hidden space-y-3">
            {isLoading ? (
              <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-8 text-center text-slate-400">
                <div className="w-8 h-8 border-4 border-sky-400 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                Đang tải lịch booking...
              </div>
            ) : groupedMobileCalendar.length === 0 ? (
              <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-8 text-center text-slate-500 italic text-sm">
                Không có chuyến nào trong khoảng thời gian này.
              </div>
            ) : (
              groupedMobileCalendar.map(([date, items]) => (
                <MobileAccordionDay
                  key={date}
                  date={date}
                  items={items}
                  openViewModal={openViewModal}
                  openEditModal={openEditModal}
                  openPaymentsModal={(id) => setPaymentModalBookingId(id)}
                  askDelete={askDelete}
                  getRouteName={getRouteName}
                  getCarName={getCarName}
                  getDriverName={getDriverName}
                  getWarnings={getWarnings}
                  copyBooking={copyBooking}
                />
              ))
            )}
          </div>

          {/* DESKTOP CALENDAR GRID */}
          <div className="hidden md:block">
            <div className="grid grid-cols-7 bg-[#0a0d1a] rounded-xl overflow-hidden border border-slate-700">
              {["CN", "T2", "T3", "T4", "T5", "T6", "T7"].map((d) => (
                <div
                  key={d}
                  className="px-2 py-2 text-center text-xs font-semibold bg-[#0d1326] border-b border-slate-700 text-slate-300"
                >
                  {d}
                </div>
              ))}

              {days.map((day, idx) => {
                if (!day) {
                  return (
                    <div
                      key={idx}
                      className="min-h-[120px] bg-[#0c1322]/40 border-r border-b border-slate-700"
                    />
                  );
                }

                const dateStr = formatLocalDate(day);
                const list = bookingsByDate[dateStr] || [];
                const isToday = dateStr === todayStr;

                return (
                  <div
                    key={dateStr}
                    className="min-h-[120px] border-r border-b border-slate-700 p-1.5 bg-[#0c1322] align-top"
                  >
                    <div className="flex items-center justify-between mb-1">
                      <div
                        className={`w-6 h-6 flex items-center justify-center rounded-full text-[11px] font-semibold ${
                          isToday ? "bg-blue-500 text-white" : "text-slate-300"
                        }`}
                      >
                        {day.getDate()}
                      </div>
                      {list.length > 0 && (
                        <span className="text-[9px] text-slate-500">
                          {list.length} chuyến
                        </span>
                      )}
                    </div>

                    <div className="space-y-1">
                      {list.map((b) => {
                        // Ngày tiếp nối của chuyến nhiều ngày: hiển thị gọn để không rối!
                        if (b.multi && !b.isStart) {
                          return (
                            <button
                              key={`${b.id}-${dateStr}`}
                              type="button"
                              onClick={() => openViewModal(b)}
                              className="w-full text-left px-1.5 py-1 rounded bg-blue-900/40 hover:bg-blue-800/60 border border-blue-500/30 text-[10px] text-blue-200 truncate"
                              title={`${b.full_name} • ${b.custom_route || getRouteName(b.route)} (Ngày ${b.dayIndex}/${b.totalDays})`}
                            >
                              ↩ {b.full_name} ({b.dayIndex}/{b.totalDays})
                            </button>
                          );
                        }

                        const payMeta = getPaymentStatusMeta(b.payment_status);
                        const statusMeta = getBookingStatusMeta(b.status);
                        const warnings = getWarnings(b);
                        const routeText = b.custom_route || getRouteName(b.route);

                        return (
                          <div
                            key={`${b.id}-${dateStr}`}
                            onClick={() => openViewModal(b)}
                            className={`w-full px-2 py-1.5 text-[10px] border text-left rounded cursor-pointer transition ${
                              b.multi
                                ? "bg-blue-950/70 border-blue-500/50 border-l-4 border-l-sky-400"
                                : warnings.length > 0
                                  ? "bg-slate-800/90 border-amber-500/40"
                                  : "bg-slate-800/80 border-slate-700/80"
                            } hover:bg-slate-700/80`}
                          >
                            {/* Giờ + Mã booking + Khóa */}
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-emerald-300 font-bold">
                                {formatTime24h(b.time)}
                              </span>
                              <span className="font-mono text-[9px] text-sky-300 truncate flex items-center gap-0.5">
                                {b.is_locked && <HiLockClosed className="w-2.5 h-2.5 text-amber-300" />}
                                {b.multi ? `${b.totalDays}N` : b.booking_code?.slice(-4) || ""}
                              </span>
                            </div>

                            {/* Tên khách */}
                            <div className="font-semibold text-white truncate">
                              {b.full_name || "—"}
                            </div>

                            {/* Tuyến */}
                            <div className="text-slate-300 truncate" title={routeText}>
                              {routeText || "—"}
                            </div>

                            {/* Tài xế */}
                            <div className="truncate text-[9px]">
                              {b.driver_id ? (
                                <span className="text-sky-200">TX: {getDriverName(b.driver_id)}</span>
                              ) : (
                                <span className="text-amber-300">⚠ Chưa gán TX</span>
                              )}
                            </div>

                            {/* Giá */}
                            <div
                              className={`font-bold text-[11px] mt-0.5 ${
                                Number(b.total_price || 0) === 0 ? "text-rose-400" : "text-emerald-400"
                              }`}
                            >
                              {formatVND(b.total_price)}
                            </div>

                            {/* Trạng thái chuyến + Thanh toán */}
                            <div className="flex flex-wrap gap-0.5 mt-1">
                              <span className={`px-1 rounded border text-[8.5px] ${statusMeta.className}`}>
                                {statusMeta.label}
                              </span>
                              <span className={`px-1 rounded border text-[8.5px] ${payMeta.className}`}>
                                {payMeta.label}
                              </span>
                            </div>

                            {/* Nút nhanh */}
                            <div
                              className="flex justify-end gap-1 mt-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                onClick={() => setPaymentModalBookingId(b.id)}
                                className="p-1 rounded bg-emerald-700/80 hover:bg-emerald-600 text-emerald-100"
                                title="Thu tiền / Đối soát"
                              >
                                <HiBanknotes className="w-2.5 h-2.5" />
                              </button>
                              <button
                                onClick={() => copyBooking(b)}
                                className="p-1 rounded bg-blue-700/70 hover:bg-blue-600 text-blue-100"
                                title="Copy thông tin"
                              >
                                <HiClipboard className="w-2.5 h-2.5" />
                              </button>
                              <button
                                onClick={() => openEditModal(b)}
                                className="p-1 rounded bg-slate-700 hover:bg-slate-600"
                                title="Sửa"
                              >
                                <HiPencil className="w-2.5 h-2.5" />
                              </button>
                              <button
                                onClick={() => askDelete(b.id)}
                                className="p-1 rounded bg-red-700/70 hover:bg-red-600 text-red-100"
                                title="Xóa"
                              >
                                <HiTrash className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      {!isLoading && list.length === 0 && (
                        <div className="text-[10px] text-slate-600 italic">—</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* DELETE / LOADING OVERLAY */}
      {loadingDelete && (
        <div className="fixed inset-0 bg-black/30 flex justify-center items-center z-[999]">
          <div className="w-12 h-12 border-4 border-white border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      {/* TOAST */}
      {toast && (
        <div
          className={`fixed top-5 right-5 px-4 py-2 rounded shadow-lg text-white z-[2000] ${
            toast.type === "success" ? "bg-green-600" : "bg-red-600"
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* MODAL VIEW / EDIT / ADD */}
      {modalOpen && form && (
        <ModalViewEdit
          form={form}
          setForm={setForm}
          modalMode={modalMode}
          setModalOpen={setModalOpen}
          handleSave={handleSave}
          loadingSave={loadingSave}
          drivers={drivers}
          vehicles={vehicles}
          routes={routes}
          cars={cars}
          openPaymentsModal={(id) => {
            setModalOpen(false);
            setPaymentModalBookingId(id);
          }}
        />
      )}

      {/* MODAL THU TIỀN / ĐỐI SOÁT */}
      {paymentModalBookingId && (
        <BookingPaymentsModal
          bookingId={paymentModalBookingId}
          drivers={drivers}
          onClose={() => setPaymentModalBookingId(null)}
          onChanged={load}
          showToast={showToast}
        />
      )}

      {/* POPUP CONFIRM DELETE */}
      {confirmDelete.show && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[1500]">
          <div className="bg-slate-800 border border-slate-600 rounded-xl p-5 w-[90%] max-w-sm">
            <h3 className="text-lg font-semibold mb-2 text-red-400">
              Xóa booking?
            </h3>
            <p className="text-sm text-slate-200 mb-4">
              Bạn có chắc chắn muốn xóa booking này? Hành động này không thể hoàn tác.
            </p>
            <div className="flex justify-end gap-2">
              <button
                className="px-4 py-2 rounded-lg bg-slate-600 text-sm"
                onClick={() => setConfirmDelete({ show: false, id: null })}
              >
                Hủy
              </button>
              <button
                className="px-4 py-2 rounded-lg bg-red-600 text-sm hover:bg-red-500"
                onClick={handleConfirmDelete}
              >
                Xóa
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* =========================================================================
   KPI MINI CARD
=========================================================================== */
function KpiMini({ label, value, color }) {
  return (
    <div className="bg-slate-800/60 border border-slate-700 rounded-xl px-3.5 py-2.5">
      <div className="text-[10px] text-slate-400 uppercase">{label}</div>
      <div className={`text-base font-bold mt-0.5 ${color}`}>{value}</div>
    </div>
  );
}

/* =========================================================================
   MOBILE ACCORDION (CALENDAR MODE)
=========================================================================== */

function MobileAccordionDay({
  date,
  items,
  openViewModal,
  openEditModal,
  openPaymentsModal,
  askDelete,
  getRouteName,
  getCarName,
  getDriverName,
  getWarnings,
  copyBooking,
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="border border-slate-700 rounded-xl overflow-hidden">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex justify-between items-center px-4 py-3 bg-slate-800 text-left font-semibold text-sm"
      >
        <span>
          📅 {formatDateVN(date)} ({items.length} chuyến)
        </span>
        <span>{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div className="p-3 space-y-2.5 bg-slate-900">
          {items.map((b) => {
            if (b.multi && !b.isStart) {
              return (
                <button
                  key={`${b.id}-${date}`}
                  onClick={() => openViewModal(b)}
                  className="w-full text-left px-3 py-2 rounded-lg bg-blue-900/40 border border-blue-500/30 text-xs text-blue-200"
                >
                  ↩ {b.full_name} • {b.custom_route || getRouteName(b.route)} (Ngày{" "}
                  {b.dayIndex}/{b.totalDays})
                </button>
              );
            }

            const statusMeta = getBookingStatusMeta(b.status);
            const payMeta = getPaymentStatusMeta(b.payment_status);
            const remaining = b.remaining_amount ?? (b.total_price || 0);
            const warnings = getWarnings(b);

            return (
              <div
                key={`${b.id}-${date}`}
                onClick={() => openViewModal(b)}
                className="bg-slate-800 border border-slate-700 rounded-xl p-3.5 cursor-pointer space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-mono text-xs text-sky-300">
                    {b.booking_code || "—"}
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

                <div className="font-semibold text-base text-white">{b.full_name}</div>

                <div className="text-slate-300 text-xs">
                  {b.custom_route || getRouteName(b.route)} • {b.custom_car_type || getCarName(b.car_type)}
                </div>

                <div className="text-xs text-slate-300">
                  <div>
                    Giờ đón: <b className="text-emerald-300">{formatTime24h(b.time)}</b> • SĐT:{" "}
                    {b.phone}
                  </div>
                  <div>TX: {b.driver_id ? getDriverName(b.driver_id) : "Chưa gán"}</div>
                  <div>
                    Đã thu: <span className="text-emerald-400 font-semibold">{formatVND(b.paid_amount)}</span>
                    {" • "}
                    Còn nợ:{" "}
                    <span className={remaining > 0 ? "text-rose-400 font-semibold" : "text-slate-400"}>
                      {formatVND(remaining)}
                    </span>
                  </div>
                </div>

                <div className="flex justify-between items-center pt-2">
                  <div className="text-emerald-400 font-bold text-sm">{formatVND(b.total_price)}</div>
                  <div className="flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => openPaymentsModal(b.id)}
                      className="p-2 rounded bg-emerald-700/70 text-emerald-100"
                    >
                      <HiBanknotes />
                    </button>
                    <button
                      onClick={() => copyBooking(b)}
                      className="p-2 rounded bg-blue-700/70 text-blue-100"
                    >
                      <HiClipboard />
                    </button>
                    <button
                      onClick={() => openEditModal(b)}
                      className="p-2 rounded bg-slate-700"
                    >
                      <HiPencil />
                    </button>
                    <button
                      onClick={() => askDelete(b.id)}
                      className="p-2 rounded bg-red-700/70 text-red-100"
                    >
                      <HiTrash />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* =========================================================================
   MODAL — VIEW / EDIT / ADD
=========================================================================== */

function ModalViewEdit({
  form,
  setForm,
  modalMode,
  setModalOpen,
  handleSave,
  loadingSave,
  drivers,
  vehicles,
  routes,
  cars,
  openPaymentsModal,
}) {
  const readOnly = modalMode === "view";
  const payMeta = getPaymentStatusMeta(form.payment_status);

  const [customerMatched, setCustomerMatched] = useState(null);
  const [legs, setLegs] = useState([]);
  const [newLeg, setNewLeg] = useState({
    leg_date: form.date || "",
    leg_time: "",
    route_label: "",
    pickup_place: "",
    dropoff_place: "",
    note: "",
  });

  useEffect(() => {
    if (modalMode === "add" || !form.id) return;
    let cancelled = false;
    supabase
      .from("booking_legs")
      .select("*")
      .eq("booking_id", form.id)
      .order("leg_order", { ascending: true })
      .then(({ data }) => {
        if (!cancelled) setLegs(data || []);
      });
    return () => {
      cancelled = true;
    };
  }, [modalMode, form.id]);

  async function handlePhoneChange(raw) {
    const clean = normalizePhone(raw);
    setForm((prev) => ({ ...prev, phone: clean }));
    if (clean.length >= 9) {
      const { data } = await supabase
        .from("customers")
        .select("id, full_name, email")
        .eq("phone", clean)
        .maybeSingle();
      if (data) {
        setCustomerMatched(data);
        setForm((prev) => ({
          ...prev,
          phone: clean,
          customer_id: data.id,
          full_name: prev.full_name || data.full_name,
          email: prev.email || data.email || "",
        }));
      } else {
        setCustomerMatched(null);
      }
    } else {
      setCustomerMatched(null);
    }
  }

  async function handleAddLeg() {
    if (!form.id || !newLeg.leg_date) return;
    const { data, error } = await supabase
      .from("booking_legs")
      .insert({
        booking_id: form.id,
        leg_order: legs.length + 1,
        leg_date: newLeg.leg_date,
        leg_time: newLeg.leg_time || null,
        route_label: newLeg.route_label || null,
        pickup_place: newLeg.pickup_place || null,
        dropoff_place: newLeg.dropoff_place || null,
        note: newLeg.note || null,
      })
      .select("*")
      .single();
    if (!error && data) {
      setLegs((prev) => [...prev, data]);
      setNewLeg({
        leg_date: form.date || "",
        leg_time: "",
        route_label: "",
        pickup_place: "",
        dropoff_place: "",
        note: "",
      });
    }
  }

  async function handleDeleteLeg(legId) {
    await supabase.from("booking_legs").delete().eq("id", legId);
    setLegs((prev) => prev.filter((l) => l.id !== legId));
  }

  const priceWarning =
    Number(form.total_price || 0) === 0
      ? "⚠ Cảnh báo: Giá chuyến đang là 0 đ!"
      : /\b\d{1,3}([.,]\d{3})+\b/.test(form.note || "")
        ? "⚠ Lưu ý: Ghi chú có nhắc số tiền — kiểm tra khớp với Tổng tiền."
        : null;

  return (
    <div className="fixed inset-0 bg-black/50 flex justify-center items-center z-[1000] p-3">
      <div className="bg-[#1E293B] p-6 rounded-xl w-full max-w-[540px] max-h-[85vh] overflow-y-auto border border-slate-700 relative">
        {loadingSave && (
          <div className="absolute inset-0 bg-black/40 flex justify-center items-center rounded-xl">
            <div className="w-10 h-10 border-4 border-white border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
          <h2 className="text-xl font-bold">
            {modalMode === "add"
              ? "Thêm Booking"
              : modalMode === "edit"
                ? "Sửa Booking"
                : "Chi tiết Booking"}
          </h2>
          {form.booking_code && (
            <span className="px-2 py-0.5 font-mono text-xs rounded bg-slate-900 border border-slate-600 text-sky-300">
              {form.booking_code}
            </span>
          )}
        </div>

        {modalMode !== "add" && (
          <div className="mb-4 p-3 rounded-xl bg-slate-900/70 border border-slate-700 text-xs space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-300">Tình trạng thu tiền</span>
              <span className={`px-2 py-0.5 rounded border ${payMeta.className}`}>
                {payMeta.label}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <div className="text-slate-400">Tổng giá</div>
                <div className="font-bold text-white">{formatVND(form.total_price)}</div>
              </div>
              <div>
                <div className="text-slate-400">Đã thu</div>
                <div className="font-bold text-emerald-400">{formatVND(form.paid_amount)}</div>
              </div>
              <div>
                <div className="text-slate-400">Còn nợ</div>
                <div
                  className={`font-bold ${
                    (form.remaining_amount || 0) > 0 ? "text-rose-400" : "text-emerald-300"
                  }`}
                >
                  {formatVND(form.remaining_amount)}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openPaymentsModal?.(form.id)}
              className="w-full py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs"
            >
              Mở quản lý các lần thu / đối soát
            </button>
          </div>
        )}

        <div className="space-y-3 text-sm">
          <SelectField
            label="Trạng thái chuyến"
            readOnly={readOnly}
            value={form.status}
            onChange={(v) => setForm({ ...form, status: v })}
            options={[
              { value: "new", label: "Mới (New)" },
              { value: "confirmed", label: "Đã xác nhận (Confirmed)" },
              { value: "completed", label: "Hoàn thành (Completed)" },
              { value: "cancelled", label: "Đã hủy (Cancelled)" },
            ]}
          />
          <Field
            label="Họ tên"
            readOnly={readOnly}
            value={form.full_name}
            onChange={(v) => setForm({ ...form, full_name: v })}
          />
          <Field
            label="Số điện thoại (tự xóa khoảng trắng & gợi ý khách cũ)"
            readOnly={readOnly}
            value={form.phone}
            onChange={handlePhoneChange}
          />
          {customerMatched && (
            <div className="text-[11px] text-emerald-400 -mt-2">
              ✓ Đã nhận diện khách cũ: <b>{customerMatched.full_name}</b>
            </div>
          )}
          <Field
            label="Email"
            readOnly={readOnly}
            value={form.email}
            onChange={(v) => setForm({ ...form, email: v })}
          />
          <SelectField
            label="Tuyến đường"
            readOnly={readOnly}
            value={form.route}
            onChange={(v) => setForm({ ...form, route: v })}
            options={routes.map((r) => ({ value: r.code, label: r.name }))}
          />
          <Field
            label="Tuyến tùy chỉnh (nếu không có trong danh sách)"
            readOnly={readOnly}
            value={form.custom_route}
            onChange={(v) => setForm({ ...form, custom_route: v })}
          />
          <SelectField
            label="Loại xe"
            readOnly={readOnly}
            value={form.car_type}
            onChange={(v) => setForm({ ...form, car_type: v })}
            options={cars.map((c) => ({ value: c.code, label: c.name_vi }))}
          />
          <Field
            label="Loại xe nhập tự do (nếu khác)"
            readOnly={readOnly}
            value={form.custom_car_type}
            onChange={(v) => setForm({ ...form, custom_car_type: v })}
          />
          <Field
            label="Điểm đón"
            readOnly={readOnly}
            value={form.pickup_place}
            onChange={(v) => setForm({ ...form, pickup_place: v })}
          />
          <Field
            label="Điểm trả"
            readOnly={readOnly}
            value={form.dropoff_place}
            onChange={(v) => setForm({ ...form, dropoff_place: v })}
          />
          <InputDateTime
            label="Ngày đi"
            type="date"
            readOnly={readOnly}
            displayValue={formatDateVN(form.date)}
            value={form.date}
            onChange={(v) => setForm({ ...form, date: v })}
          />
          <InputDateTime
            label="Giờ đi (24h)"
            type="time"
            readOnly={readOnly}
            displayValue={formatTime24h(form.time)}
            value={form.time}
            onChange={(v) => setForm({ ...form, time: v })}
          />
          <InputDateTime
            label="Ngày về (khứ hồi)"
            type="date"
            readOnly={readOnly}
            displayValue={form.return_date ? formatDateVN(form.return_date) : "—"}
            value={form.return_date}
            onChange={(v) => setForm({ ...form, return_date: v })}
          />
          <InputDateTime
            label="Giờ về (khứ hồi)"
            type="time"
            readOnly={readOnly}
            displayValue={form.return_time ? formatTime24h(form.return_time) : "—"}
            value={form.return_time}
            onChange={(v) => setForm({ ...form, return_time: v })}
          />
          <SelectField
            label="Tài xế"
            readOnly={readOnly}
            value={form.driver_id}
            onChange={(v) => setForm({ ...form, driver_id: v })}
            options={drivers.map((d) => ({
              value: d.id,
              label: `${d.full_name} • ${d.phone}`,
            }))}
          />
          <SelectField
            label="Xe"
            readOnly={readOnly}
            value={form.vehicle_id}
            onChange={(v) => setForm({ ...form, vehicle_id: v })}
            options={vehicles.map((x) => ({
              value: x.id,
              label: x.plate_number,
            }))}
          />
          <Field
            label="Số người lớn"
            readOnly={readOnly}
            value={form.adult_count}
            onChange={(v) => setForm({ ...form, adult_count: Number(v) || 0 })}
          />
          <Field
            label="Số trẻ em"
            readOnly={readOnly}
            value={form.child_count}
            onChange={(v) => setForm({ ...form, child_count: Number(v) || 0 })}
          />
          <Field
            label="Tổng tiền (VND)"
            readOnly={readOnly}
            value={readOnly ? formatVND(form.total_price) : form.total_price}
            onChange={(v) => setForm({ ...form, total_price: Number(v) || 0 })}
          />

          {modalMode === "add" && (
            <div className="grid grid-cols-2 gap-2 p-3 rounded-lg bg-slate-900/60 border border-slate-700">
              <Field
                label="Tiền cọc ban đầu (nếu có)"
                readOnly={false}
                value={form.initial_deposit}
                onChange={(v) =>
                  setForm({ ...form, initial_deposit: Number(v) || 0 })
                }
              />
              <SelectField
                label="Hình thức cọc"
                readOnly={false}
                value={form.initial_deposit_method}
                onChange={(v) => setForm({ ...form, initial_deposit_method: v })}
                options={[
                  { value: "transfer", label: "Chuyển khoản" },
                  { value: "cash", label: "Tiền mặt" },
                  { value: "card", label: "Thẻ" },
                ]}
              />
            </div>
          )}

          <Field
            label="Ghi chú"
            readOnly={readOnly}
            value={form.note}
            onChange={(v) => setForm({ ...form, note: v })}
          />

          {priceWarning && (
            <div className="p-2 rounded bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs">
              {priceWarning}
            </div>
          )}

          {modalMode !== "add" && form.id && (
            <div className="pt-3 mt-3 border-t border-slate-700 space-y-2">
              <div className="font-semibold text-slate-200 text-xs uppercase">
                Lịch trình nhiều chặng ({legs.length})
              </div>
              {legs.map((l, idx) => (
                <div
                  key={l.id}
                  className="p-2 rounded bg-slate-900 border border-slate-700 flex justify-between items-start text-xs gap-2"
                >
                  <div>
                    <b>Chặng {idx + 1}:</b> {formatDateVN(l.leg_date)}{" "}
                    {l.leg_time ? formatTime24h(l.leg_time) : ""} •{" "}
                    {l.route_label || `${l.pickup_place || ""} → ${l.dropoff_place || ""}`}
                    {l.note && <div className="text-slate-400">{l.note}</div>}
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => handleDeleteLeg(l.id)}
                      className="text-rose-400 hover:underline shrink-0"
                    >
                      Xóa
                    </button>
                  )}
                </div>
              ))}
              {!readOnly && (
                <div className="grid grid-cols-2 gap-2 bg-slate-900/60 p-2 rounded border border-slate-700">
                  <input
                    type="date"
                    className="p-1.5 rounded bg-slate-800 border border-slate-700 text-xs"
                    value={newLeg.leg_date}
                    onChange={(e) => setNewLeg({ ...newLeg, leg_date: e.target.value })}
                  />
                  <Time24Input
                    value={newLeg.leg_time}
                    onChange={(v) => setNewLeg({ ...newLeg, leg_time: v })}
                    compact
                  />
                  <input
                    placeholder="Tên chặng / điểm đón → trả"
                    className="col-span-2 p-1.5 rounded bg-slate-800 border border-slate-700 text-xs"
                    value={newLeg.route_label}
                    onChange={(e) => setNewLeg({ ...newLeg, route_label: e.target.value })}
                  />
                  <button
                    type="button"
                    onClick={handleAddLeg}
                    className="col-span-2 py-1.5 rounded bg-sky-700 hover:bg-sky-600 text-white text-xs"
                  >
                    + Thêm chặng
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 mt-5">
          <button className="px-4 py-2 bg-slate-600 rounded" onClick={() => setModalOpen(false)}>
            Đóng
          </button>
          {modalMode !== "view" && (
            <button className="px-4 py-2 bg-blue-600 rounded" onClick={handleSave}>
              Lưu
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
   FIELD COMPONENTS
=========================================================================== */

function Field({ label, readOnly, value, onChange }) {
  return (
    <div>
      <label className="text-xs mb-1 block">{label}</label>
      {readOnly ? (
        <div className="p-2 bg-slate-700 rounded">{value || "—"}</div>
      ) : (
        <input
          className="w-full p-2 bg-slate-700 rounded"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}

function InputDateTime({ label, type, readOnly, value, displayValue, onChange }) {
  return (
    <div>
      <label className="text-xs mb-1 block">{label}</label>
      {readOnly ? (
        <div className="p-2 bg-slate-700 rounded">{displayValue || value || "—"}</div>
      ) : type === "time" ? (
        <Time24Input value={value} onChange={onChange} />
      ) : (
        <input
          type={type}
          className="w-full p-2 bg-slate-700 rounded"
          value={value || ""}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}

/**
 * Bộ chọn giờ chuẩn 24h (00–23 : 00–59), không phụ thuộc locale AM/PM của hệ điều hành.
 */
function Time24Input({ value, onChange, compact = false }) {
  const normalized = value ? formatTime24h(value) : "";
  const match = normalized.match(/^(\d{2}):(\d{2})$/);
  const hh = match ? match[1] : "";
  const mm = match ? match[2] : "";
  const cls = compact
    ? "flex-1 p-1.5 rounded bg-slate-800 border border-slate-700 text-xs"
    : "flex-1 p-2 bg-slate-700 rounded";

  const emit = (nextH, nextM) => {
    if (!nextH && !nextM) {
      onChange("");
    } else {
      onChange(`${nextH || "00"}:${nextM || "00"}`);
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <select
        className={cls}
        value={hh}
        onChange={(e) => emit(e.target.value, mm)}
        aria-label="Giờ (24h)"
      >
        <option value="">--</option>
        {Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0")).map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      <span className="text-slate-400 font-bold">:</span>
      <select
        className={cls}
        value={mm}
        onChange={(e) => emit(hh, e.target.value)}
        aria-label="Phút"
      >
        <option value="">--</option>
        {Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0")).map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
    </div>
  );
}

function SelectField({ label, readOnly, value, onChange, options }) {
  return (
    <div>
      <label className="text-xs mb-1 block">{label}</label>
      {readOnly ? (
        <div className="p-2 bg-slate-700 rounded">
          {options.find((o) => o.value === value)?.label || "—"}
        </div>
      ) : (
        <select
          className="w-full p-2 bg-slate-700 rounded"
          value={value || ""}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">— Chọn —</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
