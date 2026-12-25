// src/pages/BookingsAdmin.jsx
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase.js";
import { HiTrash, HiPencil, HiPlus, HiChevronLeft, HiChevronRight, HiClipboard, HiBanknotes, HiLockClosed } from "react-icons/hi2";
import BookingPaymentsModal from "../components/BookingPaymentsModal.jsx";
import {
  formatVND,
  normalizePhone,
  getBookingStatusMeta,
  getPaymentStatusMeta,
} from "../utils/formatters.js";
import { exportToExcel, exportToPrintablePDF } from "../utils/exporters.js";

/* =========================================================================
   MAIN COMPONENT — BOOKINGS ADMIN (MOBILE LIST + DESKTOP CALENDAR)
=========================================================================== */

export default function BookingsAdmin() {
  // ====== INIT DATES (THÁNG HIỆN TẠI) ======
  const now = new Date();
  const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);

  const defaultFrom = formatLocalDate(firstOfMonth);
  const defaultTo = formatLocalDate(lastOfMonth);

  const [currentMonth, setCurrentMonth] = useState(firstOfMonth);

  const [bookings, setBookings] = useState([]);
  const [search, setSearch] = useState("");
  const [filterDriver, setFilterDriver] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [filterPayment, setFilterPayment] = useState("");
  const [fromDate, setFromDate] = useState(defaultFrom);
  const [toDate, setToDate] = useState(defaultTo);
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

  // 👉 state cho popup confirm xoá
  const [confirmDelete, setConfirmDelete] = useState({
    show: false,
    id: null,
  });

  // 👉 state cho popup thu tiền / đối soát
  const [paymentModalBookingId, setPaymentModalBookingId] = useState(null);

  function showToast(message, type = "success") {
    setToast({ message, type });
    setTimeout(() => setToast(null), 2500);
  }

  /* =========================================================================
     HELPERS
  ========================================================================= */

  function formatDateVN(dateStr) {
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return "—";
    return `${String(d.getDate()).padStart(2, "0")}/${String(
      d.getMonth() + 1
    ).padStart(2, "0")}/${d.getFullYear()}`;
  }

  function formatLocalDate(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
      2,
      "0"
    )}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function getMonthRange(date) {
    const y = date.getFullYear();
    const m = date.getMonth();
    return {
      start: new Date(y, m, 1),
      end: new Date(y, m + 1, 0),
    };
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

  function groupByDate(list) {
    const groups = {};
    list.forEach((b) => {
      if (!groups[b.date]) groups[b.date] = [];
      groups[b.date].push(b);
    });
    return Object.entries(groups);
  }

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

  function getRouteName(code) {
    const route = routes.find((r) => r.code === code);
    return route ? route.name : code;
  }

  function getCarName(code) {
    const car = cars.find((c) => c.code === code);
    return car ? car.name_vi : code;
  }


  // Multi-day booking: trải từ date -> return_date
  function expandDates(b) {
    if (!b.date) return [];
    const start = new Date(b.date);
    const end = b.return_date ? new Date(b.return_date) : start;
    const arr = [];
    let cur = new Date(start);

    while (cur <= end) {
      arr.push(formatLocalDate(cur));
      cur.setDate(cur.getDate() + 1);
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
📧 Email: ${b.email || '—'}
🚗 Tuyến: ${routeName}
🚘 Loại xe: ${carName}
📍 Điểm đón: ${b.pickup_place || '—'}
🏁 Điểm trả: ${b.dropoff_place || '—'}
📅 Ngày đi: ${formatDateVN(b.date)}
⏰ Giờ đi: ${b.time}
📝 Ghi chú: ${b.note || '—'}
🤑 Tổng tiền: ${formatVND(b.total_price)}
✅ Đã thu: ${formatVND(b.paid_amount)} • Còn nợ: ${formatVND(remaining)}
———————————————`;
  }

  function copyBooking(b) {
    const routeName = getRouteName(b.route);
    const carName = getCarName(b.car_type);
    const text = formatBookingText(b, routeName, carName);
    navigator.clipboard.writeText(text);
    showToast("Đã copy thông tin booking!");
  }
  /* =========================================================================
     LOADERS
  ========================================================================= */

  async function load() {
    setLoadingPage(true);
    let query = supabase.from("bookings").select("*");

    if (search) {
      const s = search.trim();
      const sPhone = normalizePhone(s);
      query = query.or(
        `full_name.ilike.%${s}%,phone.ilike.%${sPhone}%,booking_code.ilike.%${s}%`
      );
    }
    if (filterDriver) {
      query = query.eq("driver_id", filterDriver);
    }
    if (filterStatus) {
      query = query.eq("status", filterStatus);
    }
    if (filterPayment) {
      query = query.eq("payment_status", filterPayment);
    }

    query = query.lte("date", toDate);


    const { data, error } = await query;
    setLoadingPage(false);

    if (!error && data) {
      const filtered = data.filter((b) => {
        const start = b.date;
        const end = b.return_date ? b.return_date : b.date;

        return start <= toDate && end >= fromDate;
      });

      setBookings(
        filtered.sort((a, b) => {
          const d1 = new Date(a.date);
          const d2 = new Date(b.date);
          if (d1 - d2 !== 0) return d1 - d2;
          return (a.time || "").localeCompare(b.time || "");
        })
      );
    }
  }

  async function loadDrivers() {
    const { data } = await supabase
      .from("drivers")
      .select("*")
      .order("full_name");
    setDrivers(data || []);
  }

  async function loadVehicles() {
    const { data } = await supabase
      .from("vehicles")
      .select("*")
      .order("plate_number");
    setVehicles(data || []);
  }

  async function loadRoutes() {
    const { data } = await supabase
      .from("routes")
      .select("code,name")
      .order("name");
    setRoutes(data || []);
  }

  async function loadCars() {
    const { data } = await supabase
      .from("cars")
      .select("id, code, name_vi, seat_count, base_price")
      .order("seat_count");
    setCars(data || []);
  }

  useEffect(() => {
    load();
  }, [search, filterDriver, filterStatus, filterPayment, fromDate, toDate]);

  useEffect(() => {
    loadDrivers();
    loadVehicles();
    loadRoutes();
    loadCars();
  }, []);

  /* =========================================================================
     FIX SCROLL — LOCK BODY WHEN MODAL OPEN
  ========================================================================= */

  useEffect(() => {
    if (modalOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "auto";
    }

    return () => {
      document.body.style.overflow = "auto";
    };
  }, [modalOpen]);

  /* =========================================================================
     DELETE BOOKING (DÙNG POPUP CONFIRM)
  ========================================================================= */

  const askDelete = (id) => {
    setConfirmDelete({ show: true, id });
  };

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

  /* =========================================================================
     SAVE (ADD / EDIT)
  ========================================================================= */

  const handleSave = async () => {
    if (!form) return;

    // Validate: bắt buộc chọn ngày đi
    if (!form.date) {
      return showToast("Vui lòng chọn ngày đi!", "error");
    }

    setLoadingSave(true);

    // Exclude generated/read-only payment summary columns from direct write
    const cleanPhone = normalizePhone(form.phone);
    let customerId = form.customer_id || null;

    // Tự động tạo/cập nhật khách hàng theo SĐT (không khoảng trắng)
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

      // Nếu nhập tiền cọc ban đầu khi tạo booking -> ghi 1 dòng vào booking_payments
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
      const res = await supabase
        .from("bookings")
        .update(payload)
        .eq("id", form.id);
      error = res.error;
    }

    setLoadingSave(false);

    if (error) return showToast(error.message || "Lưu thất bại!", "error");

    showToast("Lưu thành công!", "success");
    setModalOpen(false);
    load();
  };

  /* =========================================================================
     CALENDAR DATA (DESKTOP)
  ========================================================================= */

  const grouped = groupByDate(bookings); // dùng cho mobile

  const t = new Date();
  const todayStr = formatLocalDate(t);
  const days = buildCalendarDays(currentMonth);

  const bookingsByDate = {};
  bookings.forEach((b) => {
    const dayList = expandDates(b);
    dayList.forEach((dayStr) => {
      if (!bookingsByDate[dayStr]) bookingsByDate[dayStr] = [];
      bookingsByDate[dayStr].push({
        ...b,
        isStart: dayStr === b.date,
        isEnd: b.return_date ? dayStr === b.return_date : true,
        multi: dayList.length > 1,
      });
    });
  });

  const monthLabel = currentMonth.toLocaleDateString("vi-VN", {
    month: "long",
    year: "numeric",
  });

  const prevMonth = () => {
    setCurrentMonth((prev) => {
      const y = prev.getFullYear();
      const m = prev.getMonth() - 1;
      const first = new Date(y, m, 1);
      const last = new Date(y, m + 1, 0);
      setFromDate(formatLocalDate(first));
      setToDate(formatLocalDate(last));
      return first;
    });
  };

  const nextMonth = () => {
    setCurrentMonth((prev) => {
      const y = prev.getFullYear();
      const m = prev.getMonth() + 1;
      const first = new Date(y, m, 1);
      const last = new Date(y, m + 1, 0);
      setFromDate(formatLocalDate(first));
      setToDate(formatLocalDate(last));
      return first;
    });
  };

  const openAdd = () => {
    setForm(rowToForm({}));
    setModalMode("add");
    setModalOpen(true);
  };



  /* =========================================================================
     RENDER
  ========================================================================= */

  return (
    <div className="p-6 text-slate-200 relative">
      {/* HEADER + SEARCH */}
      {/* ===== DESKTOP HEADER ===== */}
      <div className="hidden sm:block">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">

          <div className="flex items-center gap-4 flex-1">
            <h1 className="text-2xl font-bold whitespace-nowrap">
              Quản lý Booking
            </h1>

            <input
              placeholder="Tìm kiếm tên hoặc số điện thoại..."
              className="bg-slate-700 p-3 rounded-lg w-full sm:max-w-xs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />

            <div className="flex items-center gap-3">
              {/* prev */}
              <button onClick={prevMonth} className="p-2 rounded-lg bg-slate-700">
                <HiChevronLeft />
              </button>

              <div className="text-lg font-semibold">{monthLabel}</div>

              {/* next */}
              <button onClick={nextMonth} className="p-2 rounded-lg bg-slate-700">
                <HiChevronRight />
              </button>
            </div>

            <div className="flex gap-2 ml-auto">
              <button
                onClick={() => {
                  try {
                    exportToExcel(
                      bookings.map((b) => ({
                        "Mã Booking": b.booking_code || "",
                        "Ngày": b.date || "",
                        "Giờ": b.time || "",
                        "Khách hàng": b.full_name || "",
                        "SĐT": b.phone || "",
                        "Tuyến": b.custom_route || getRouteName(b.route),
                        "Loại xe": b.custom_car_type || getCarName(b.car_type),
                        "Tài xế": drivers.find((d) => d.id === b.driver_id)?.full_name || "",
                        "Tổng giá": b.total_price || 0,
                        "Đã thu": b.paid_amount || 0,
                        "Còn nợ": b.remaining_amount ?? (b.total_price || 0),
                        "Trạng thái": getBookingStatusMeta(b.status).label,
                        "Thanh toán": getPaymentStatusMeta(b.payment_status).label,
                        "Ghi chú": b.note || "",
                      })),
                      `bookings-${fromDate}-${toDate}`,
                      "Bookings"
                    );
                  } catch (e) {
                    showToast(e.message, "error");
                  }
                }}
                className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white"
              >
                Xuất Excel
              </button>
              <button
                onClick={() => {
                  try {
                    exportToPrintablePDF({
                      title: `Danh sách Booking (${monthLabel})`,
                      subtitle: `Tổng số: ${bookings.length} chuyến`,
                      columns: [
                        { key: "code", label: "Mã" },
                        { key: "date", label: "Ngày/Giờ" },
                        { key: "customer", label: "Khách / SĐT" },
                        { key: "route", label: "Tuyến" },
                        { key: "total", label: "Tổng giá", align: "right" },
                        { key: "debt", label: "Còn nợ", align: "right" },
                        { key: "pay", label: "Thu tiền" },
                      ],
                      rows: bookings.map((b) => ({
                        code: b.booking_code || "—",
                        date: `${b.date || ""} ${b.time || ""}`,
                        customer: `${b.full_name} (${b.phone || ""})`,
                        route: b.custom_route || getRouteName(b.route),
                        total: formatVND(b.total_price),
                        debt: formatVND(b.remaining_amount ?? b.total_price),
                        pay: getPaymentStatusMeta(b.payment_status).label,
                      })),
                    });
                  } catch (e) {
                    showToast(e.message, "error");
                  }
                }}
                className="px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white"
              >
                Xuất PDF
              </button>
            </div>
          </div>

          <button
            className="fixed bottom-8 right-8 z-[100] px-5 py-4 bg-blue-600 hover:bg-blue-500 rounded-full flex items-center gap-2 shadow-[0_8px_30px_rgb(0,0,0,0.4)] hover:scale-105 active:scale-95 transition-all duration-300 ring-4 ring-blue-600/10"
            onClick={openAdd}
            title="Thêm Booking"
          >
            <HiPlus className="text-xl" />
            <span className="hidden sm:inline font-bold">Thêm Booking</span>
          </button>

        </div>

        {/* ADVANCED FILTER BAR */}
        <div className="flex flex-wrap gap-3 mb-4 text-xs">
          <select
            className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2"
            value={filterDriver}
            onChange={(e) => setFilterDriver(e.target.value)}
          >
            <option value="">Tất cả tài xế</option>
            {drivers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.full_name}
              </option>
            ))}
          </select>

          <select
            className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
          >
            <option value="">Tất cả trạng thái chuyến</option>
            <option value="new">Mới (New)</option>
            <option value="confirmed">Đã xác nhận (Confirmed)</option>
            <option value="completed">Hoàn thành (Completed)</option>
            <option value="cancelled">Đã hủy (Cancelled)</option>
          </select>

          <select
            className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2"
            value={filterPayment}
            onChange={(e) => setFilterPayment(e.target.value)}
          >
            <option value="">Tất cả thanh toán</option>
            <option value="unpaid">Chưa thu</option>
            <option value="partial">Thu một phần</option>
            <option value="paid">Đã thu đủ</option>
            <option value="overpaid">Thu dư</option>
          </select>
        </div>
      </div>

      {/* ===== MOBILE HEADER ===== */}
      {/* ===== MOBILE HEADER CARD ===== */}
      <div className="sm:hidden mb-4 px-0">
        <div
          className="
      mx-auto
      w-full
      max-w-[420px]
      rounded-2xl
      bg-[#0b1220]/90
      border border-slate-700/60
      shadow-lg
      p-4
      space-y-4
    "
        >
          {/* Title + Add */}
          <div className="flex items-center justify-between">
            <h1 className="text-xl font-bold text-white">
              Quản lý Booking
            </h1>

            <button
              onClick={openAdd}
              className="
          w-10 h-10
          rounded-xl
          bg-blue-600
          flex items-center justify-center
          text-white
          text-xl
        "
            >
              +
            </button>
          </div>

          {/* Search */}
          <input
            placeholder="Tìm tên hoặc SĐT..."
            className="
        w-full
        bg-slate-700/80
        border border-slate-600
        focus:border-blue-500
        focus:ring-2 focus:ring-blue-500/40
        rounded-xl
        px-4 py-3
        text-slate-100
        placeholder:text-slate-400
        outline-none
      "
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          {/* Month nav */}
          <div className="flex items-center justify-between">
            <button
              onClick={prevMonth}
              className="
          w-10 h-10
          rounded-xl
          bg-slate-700/80
          flex items-center justify-center
          text-slate-200
        "
            >
              <HiChevronLeft />
            </button>

            <div className="text-base font-semibold text-slate-100">
              {monthLabel}
            </div>

            <button
              onClick={nextMonth}
              className="
          w-10 h-10
          rounded-xl
          bg-slate-700/80
          flex items-center justify-center
          text-slate-200
        "
            >
              <HiChevronRight />
            </button>
          </div>
        </div>
      </div>



      {/* MOBILE LIST (giữ nguyên) */}
      <div className="sm:hidden space-y-4">
        {grouped.map(([date, items]) => (
          <MobileAccordionDay
            key={date}
            date={date}
            items={items}
            formatDateVN={formatDateVN}
            openViewModal={(r) => {
              setForm(rowToForm(r));
              setModalMode("view");
              setModalOpen(true);
            }}
            openEditModal={(r) => {
              setForm(rowToForm(r));
              setModalMode("edit");
              setModalOpen(true);
            }}
            openPaymentsModal={(id) => setPaymentModalBookingId(id)}
            askDelete={askDelete}
            getRouteName={getRouteName}
            getCarName={getCarName}
            copyBooking={copyBooking}
          />
        ))}
      </div>

      {/* DESKTOP CALENDAR VIEW */}
      <div className="hidden sm:block">
        {/* Month navigation */}


        {/* CALENDAR GRID */}
        <div className="grid grid-cols-7 bg-[#0a0d1a] rounded-xl overflow-hidden border border-slate-700">
          {["CN", "T2", "T3", "T4", "T5", "T6", "T7"].map((d) => (
            <div
              key={d}
              className="px-2 py-2 text-center text-sm bg-[#0d1326] border-b border-slate-700 text-slate-300"
            >
              {d}
            </div>
          ))}

          {days.map((day, idx) => {
            if (!day)
              return (
                <div
                  key={idx}
                  className="h-[120px] bg-[#0c1322]/40 border-r border-b border-slate-700"
                />
              );

            const dateStr = formatLocalDate(day);
            const list = bookingsByDate[dateStr] || [];
            const isToday = dateStr === todayStr;

            return (
              <div
                key={dateStr}
                className="border-r border-b border-slate-700 px-2 pt-2 bg-[#0c1322] align-top"
              >
                <div className="flex items-center justify-between mb-1">
                  <div
                    className={`w-7 h-7 flex items-center justify-center rounded-full text-xs ${isToday ? "bg-blue-500 text-white" : "text-slate-300"
                      }`}
                  >
                    {day.getDate()}
                  </div>
                </div>

                <div className="space-y-1">
                  {list.map((b) => {
                    const payMeta = getPaymentStatusMeta(b.payment_status);
                    const statusMeta = getBookingStatusMeta(b.status);
                    const remaining = b.remaining_amount ?? (b.total_price || 0);
                    return (
                    <div
                      key={b.id}
                      onClick={() => {
                        setForm(rowToForm(b));
                        setModalMode("view");
                        setModalOpen(true);
                      }}
                      className={`w-full px-2 py-2 text-[11px] border border-slate-700/70 text-left rounded cursor-pointer
      ${b.multi ? "bg-blue-900/50" : "bg-slate-800/80"}
      ${b.isStart ? "rounded-l-lg border-l-4 border-l-emerald-400" : ""}
      ${b.isEnd ? "rounded-r-lg border-r-4 border-r-emerald-400" : ""}
      hover:bg-slate-700/80
    `}
                    >
                      {/* Mã booking + trạng thái khóa */}
                      <div className="flex items-center justify-between gap-1 mb-0.5">
                        <span className="font-mono text-[9px] text-sky-300 truncate">
                          {b.booking_code || "—"}
                        </span>
                        {b.is_locked && (
                          <HiLockClosed className="w-3 h-3 text-amber-300 shrink-0" title="Đã khóa đối soát" />
                        )}
                      </div>

                      {/* Tuyến */}
                      <div className="truncate font-semibold text-slate-200">
                        {getRouteName(b.route)}
                      </div>

                      {/* Loại xe */}
                      <div className="text-[10px] text-slate-400 mb-1">
                        {getCarName(b.car_type)} • <span className={`px-1 rounded border text-[9px] ${statusMeta.className}`}>{statusMeta.label}</span>
                      </div>

                      {/* Giá + trạng thái thu */}
                      <div className="text-green-400 font-bold text-[12px]">
                        {formatVND(b.total_price)}
                      </div>
                      <div className="flex items-center justify-between gap-1 mt-0.5 mb-1.5">
                        <span className={`px-1 py-0.2 rounded border text-[9px] ${payMeta.className}`}>
                          {payMeta.label}
                        </span>
                        {remaining > 0 && (b.paid_amount || 0) > 0 && (
                          <span className="text-[9px] text-rose-300">
                            Nợ {formatVND(remaining)}
                          </span>
                        )}
                      </div>

                      {/* Giờ + nút thu tiền/copy/edit/delete */}
                      <div className="flex justify-between items-center">
                        <span className="text-emerald-300 font-semibold text-[12px]">
                          {b.time}
                        </span>

                        <div className="flex gap-1">
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              setPaymentModalBookingId(b.id);
                            }}
                            className="p-1 rounded bg-emerald-700/80 hover:bg-emerald-600 text-emerald-100 cursor-pointer"
                            title="Thu tiền / Đối soát"
                          >
                            <HiBanknotes className="w-3 h-3" />
                          </div>

                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              copyBooking(b);
                            }}
                            className="p-1 rounded bg-blue-700/70 hover:bg-blue-600 text-blue-100 cursor-pointer"
                            title="Copy thông tin"
                          >
                            <HiClipboard className="w-3 h-3" />
                          </div>

                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              setForm(rowToForm(b));
                              setModalMode("edit");
                              setModalOpen(true);
                            }}
                            className="p-1 rounded bg-slate-700/80 hover:bg-slate-600 cursor-pointer"
                          >
                            <HiPencil className="w-3 h-3" />
                          </div>

                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              askDelete(b.id);
                            }}
                            className="p-1 rounded bg-red-700/70 hover:bg-red-600 text-red-100 cursor-pointer"
                          >
                            <HiTrash className="w-3 h-3" />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                  })}



                  {list.length === 0 && (
                    <div className="text-[10px] text-slate-500 italic">
                      Không có chuyến
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {/* LOADING OVERLAY */}
      {(loadingPage || loadingDelete) && (
        <div className="fixed inset-0 bg-black/30 flex justify-center items-center z-[999]">
          <div className="w-12 h-12 border-4 border-white border-t-transparent rounded-full animate-spin" />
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
   MOBILE ACCORDION
=========================================================================== */

function MobileAccordionDay({
  date,
  items,
  formatDateVN,
  openViewModal,
  openEditModal,
  openPaymentsModal,
  askDelete,
  getRouteName,
  getCarName,
  copyBooking,
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="border border-slate-700 rounded-lg overflow-hidden">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex justify-between items-center px-4 py-3 bg-slate-800 text-left font-semibold"
      >
        <span>📅 {formatDateVN(date)}</span>
        <span>{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div className="p-3 space-y-3 bg-slate-900">
          {items.map((b) => {
            const payMeta = getPaymentStatusMeta(b.payment_status);
            const remaining = b.remaining_amount ?? (b.total_price || 0);
            return (
            <div
              key={b.id}
              onClick={() => openViewModal(b)}
              className="bg-slate-800 border border-slate-700 rounded-xl p-4 cursor-pointer hover:border-slate-500 transition"
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-mono text-xs text-sky-300">{b.booking_code || "—"}</span>
                <span className={`px-2 py-0.5 text-[10px] rounded border ${payMeta.className}`}>
                  {payMeta.label}
                </span>
              </div>

              <div className="font-semibold text-lg">{b.full_name}</div>

              <div className="text-slate-400 text-sm">
                {getRouteName(b.route)} • {getCarName(b.car_type)}
              </div>

              <div className="text-sm mt-2">
                <div>SĐT: {b.phone}</div>
                <div>Giờ đi: {b.time}</div>
                <div className="text-xs text-slate-300 mt-1">
                  Đã thu: <span className="text-emerald-400 font-semibold">{formatVND(b.paid_amount)}</span>
                  {" • "}
                  Còn nợ: <span className={remaining > 0 ? "text-rose-400 font-semibold" : "text-slate-400"}>{formatVND(remaining)}</span>
                </div>
              </div>

              <div className="flex justify-between items-center mt-4">
                <div className="text-green-400 font-bold">
                  {formatVND(b.total_price)}
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      openPaymentsModal(b.id);
                    }}
                    className="p-2 rounded bg-emerald-700/60 hover:bg-emerald-600 text-emerald-100"
                    title="Thu tiền / Đối soát"
                  >
                    <HiBanknotes />
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      copyBooking(b);
                    }}
                    className="p-2 rounded hover:bg-blue-700 text-blue-300 hover:text-white"
                    title="Copy thông tin"
                  >
                    <HiClipboard />
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      openEditModal(b);
                    }}
                    className="p-2 rounded hover:bg-slate-700"
                  >
                    <HiPencil />
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      askDelete(b.id);
                    }}
                    className="p-2 rounded hover:bg-red-700 text-red-300 hover:text-white"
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

  // Tự động điền thông tin khách cũ theo SĐT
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
    if (modalMode !== "add" && form.id) {
      supabase
        .from("booking_legs")
        .select("*")
        .eq("booking_id", form.id)
        .order("leg_order", { ascending: true })
        .then(({ data }) => setLegs(data || []));
    } else {
      setLegs([]);
    }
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
      setNewLeg({ leg_date: form.date || "", leg_time: "", route_label: "", pickup_place: "", dropoff_place: "", note: "" });
    }
  }

  async function handleDeleteLeg(legId) {
    await supabase.from("booking_legs").delete().eq("id", legId);
    setLegs((prev) => prev.filter((l) => l.id !== legId));
  }

  // Cảnh báo giá 0đ hoặc ghi chú chứa số tiền có khả năng khác tổng giá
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

        {/* Payment Summary Bar for existing booking */}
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
                <div className={`font-bold ${(form.remaining_amount || 0) > 0 ? "text-rose-400" : "text-emerald-300"}`}>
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
            value={form.date}
            onChange={(v) => setForm({ ...form, date: v })}
          />

          <InputDateTime
            label="Giờ đi"
            type="time"
            readOnly={readOnly}
            value={form.time}
            onChange={(v) => setForm({ ...form, time: v })}
          />

          <InputDateTime
            label="Ngày về (khứ hồi)"
            type="date"
            readOnly={readOnly}
            value={form.return_date}
            onChange={(v) => setForm({ ...form, return_date: v })}
          />

          <InputDateTime
            label="Giờ về (khứ hồi)"
            type="time"
            readOnly={readOnly}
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
            onChange={(v) =>
              setForm({ ...form, adult_count: Number(v) || 0 })
            }
          />

          <Field
            label="Số trẻ em"
            readOnly={readOnly}
            value={form.child_count}
            onChange={(v) =>
              setForm({ ...form, child_count: Number(v) || 0 })
            }
          />

          <Field
            label="Tổng tiền (VND)"
            readOnly={readOnly}
            value={readOnly ? formatVND(form.total_price) : form.total_price}
            onChange={(v) =>
              setForm({ ...form, total_price: Number(v) || 0 })
            }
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

          {/* MULTI-LEG SECTION (for existing booking) */}
          {modalMode !== "add" && form.id && (
            <div className="pt-3 mt-3 border-t border-slate-700 space-y-2">
              <div className="font-semibold text-slate-200 text-xs uppercase">
                Lịch trình nhiều chặng ({legs.length})
              </div>
              {legs.map((l, idx) => (
                <div key={l.id} className="p-2 rounded bg-slate-900 border border-slate-700 flex justify-between items-start text-xs gap-2">
                  <div>
                    <b>Chặng {idx + 1}:</b> {l.leg_date} {l.leg_time || ""} • {l.route_label || `${l.pickup_place || ""} → ${l.dropoff_place || ""}`}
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
                  <input
                    type="time"
                    className="p-1.5 rounded bg-slate-800 border border-slate-700 text-xs"
                    value={newLeg.leg_time}
                    onChange={(e) => setNewLeg({ ...newLeg, leg_time: e.target.value })}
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
          <button
            className="px-4 py-2 bg-slate-600 rounded"
            onClick={() => setModalOpen(false)}
          >
            Đóng
          </button>

          {modalMode !== "view" && (
            <button
              className="px-4 py-2 bg-blue-600 rounded"
              onClick={handleSave}
            >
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

function InputDateTime({ label, type, readOnly, value, onChange }) {
  return (
    <div>
      <label className="text-xs mb-1 block">{label}</label>
      {readOnly ? (
        <div className="p-2 bg-slate-700 rounded">{value || "—"}</div>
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
