import { useEffect, useState, useMemo } from "react";
import { supabase } from "../lib/supabase.js";
import { HiChevronLeft, HiChevronRight } from "react-icons/hi2";

export default function ScheduleCalendar() {

    const [currentMonth, setCurrentMonth] = useState(() => {
        const d = new Date();
        return new Date(d.getFullYear(), d.getMonth(), 1);
    });

    const [bookings, setBookings] = useState([]);
    const [drivers, setDrivers] = useState([]);
    const [vehicles, setVehicles] = useState([]);
    const [routesData, setRoutesData] = useState([]);
    const [cars, setCars] = useState([]);

    const [assignedMap, setAssignedMap] = useState({}); // ⭐ TRẠNG THÁI PHÂN CÔNG

    const [loading, setLoading] = useState(true);
    const [toast, setToast] = useState(null);

    const [selectedBooking, setSelectedBooking] = useState(null);
    const [saving, setSaving] = useState(false);
    const [notifying, setNotifying] = useState(false);

    // Phát hiện trùng lịch tài xế / xe với booking đang chọn
    const conflicts = useMemo(() => {
        if (!selectedBooking) return [];
        const startA = selectedBooking.date;
        const endA = selectedBooking.return_date || selectedBooking.date;
        const found = [];

        bookings.forEach((other) => {
            if (other.id === selectedBooking.id) return;
            if (other.status === "cancelled") return;
            const startB = other.date;
            const endB = other.return_date || other.date;
            const overlaps = startA <= endB && endA >= startB;
            if (!overlaps) return;

            if (selectedBooking.driver_id && other.driver_id === selectedBooking.driver_id) {
                found.push(
                    `Trùng tài xế với ${other.booking_code || other.full_name} (${other.date} ${other.time || ""})`
                );
            }
            if (selectedBooking.vehicle_id && other.vehicle_id === selectedBooking.vehicle_id) {
                found.push(
                    `Trùng xe với ${other.booking_code || other.full_name} (${other.date} ${other.time || ""})`
                );
            }
        });
        return found;
    }, [selectedBooking, bookings]);

    async function handleNotifyDriver() {
        if (!selectedBooking?.driver_id) {
            return showToast("Vui lòng chọn tài xế trước khi gửi thông báo!", "error");
        }
        const drv = drivers.find((d) => d.id === selectedBooking.driver_id);
        setNotifying(true);
        try {
            const res = await fetch("/api/sendnotidriver", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    booking_id: selectedBooking.id,
                    booking_code: selectedBooking.booking_code,
                    driver_id: drv?.id,
                    driver_name: drv?.full_name,
                    driver_email: drv?.email,
                    driver_phone: drv?.phone,
                    customer_name: selectedBooking.full_name,
                    customer_phone: selectedBooking.phone,
                    date: selectedBooking.date,
                    time: selectedBooking.time,
                    route: getRouteName(selectedBooking.route),
                    pickup_place: selectedBooking.pickup_place,
                    dropoff_place: selectedBooking.dropoff_place,
                }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                showToast(json.error || "Không gửi được thông báo!", "error");
            } else {
                showToast("Đã gửi thông báo chuyến mới cho tài xế!");
            }
        } catch (err) {
            showToast(`Lỗi gửi thông báo: ${err.message}`, "error");
        } finally {
            setNotifying(false);
        }
    }

    /* ============================================================
       HELPERS
    ============================================================ */

    const formatLocalDate = (date) =>
        `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
            2,
            "0"
        )}-${String(date.getDate()).padStart(2, "0")}`;

    const formatDateVN = (dateStr) => {
        const d = new Date(dateStr);
        return `${String(d.getDate()).padStart(2, "0")}/${String(
            d.getMonth() + 1
        ).padStart(2, "0")}/${d.getFullYear()}`;
    };

    const showToast = (message, type = "success") => {
        setToast({ message, type });
        setTimeout(() => setToast(null), 2500);
    };

    function getMonthRange(date) {
        const y = date.getFullYear();
        const m = date.getMonth();

        return {
            from: formatLocalDate(new Date(y, m, 1)),
            to: formatLocalDate(new Date(y, m + 1, 0)),
            start: new Date(y, m, 1),
            end: new Date(y, m + 1, 0),
        };
    }

    function buildCalendarDays(date) {
        const { start, end } = getMonthRange(date);
        const days = [];
        const firstDay = start.getDay();

        for (let i = 0; i < firstDay; i++) days.push(null);
        for (let d = 1; d <= end.getDate(); d++) {
            days.push(new Date(start.getFullYear(), start.getMonth(), d));
        }

        return days;
    }

    /* MULTI-DAY EXPAND */
    function expandDates(b) {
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

    /* ============================================================
       LOADERS
    ============================================================ */

    async function loadDriversAndVehicles() {
        const [{ data: dDrivers }, { data: dVehicles }] = await Promise.all([
            supabase.from("drivers").select("*").order("full_name"),
            supabase.from("vehicles").select("*").order("plate_number"),
        ]);
        setDrivers(dDrivers || []);
        setVehicles(dVehicles || []);
    }

    async function loadRoutes() {
        const { data } = await supabase.from("routes").select("code,name");
        setRoutesData(data || []);
    }

    async function loadCars() {
        const { data } = await supabase
            .from("cars")
            .select("code,name_vi")
            .order("seat_count");
        setCars(data || []);
    }

    // ⭐ LOAD ASSIGNMENT STATUS
    async function loadAssignments() {
        const { data } = await supabase
            .from("driver_assignments")
            .select("booking_id, driver_id")
            .not("driver_id", "is", null);

        const map = {};
        (data || []).forEach((a) => {
            map[a.booking_id] = true;
        });

        setAssignedMap(map);
    }

    async function loadBookings() {
        setLoading(true);

        const { from, to } = getMonthRange(currentMonth);

        // 👉 Query RỘNG: chỉ chặn mốc trên
        const { data, error } = await supabase
            .from("bookings")
            .select("*")
            .lte("date", to)          // booking bắt đầu trước khi tháng kết thúc
            .order("date")
            .order("time");

        if (!error && data) {
            // 👉 FILTER OVERLAP Ở FRONTEND (QUAN TRỌNG)
            const filtered = data.filter((b) => {
                const start = b.date;
                const end = b.return_date && b.return_date !== ""? b.return_date: b.date;


                // booking giao với khoảng tháng
                return start <= to && end >= from;
            });

            setBookings(filtered);
            loadAssignments(); // ⭐ LOAD MÀU PHÂN CÔNG
        }

        setLoading(false);
    }

    useEffect(() => {
        loadDriversAndVehicles();
        loadRoutes();
        loadCars();
    }, []);

    useEffect(() => {
        loadBookings();
    }, [currentMonth]);

    /* UI HELPERS */
    const getDriverById = (id) =>
        drivers.find((x) => x.id === id) || null;

    const getDriverName = (id) =>
        getDriverById(id)?.full_name || "Chưa phân công";

    const getVehicleLabel = (id) => {
        const v = vehicles.find((x) => x.id === id);
        if (!v) return "Chưa gán xe";
        return [v.plate_number, v.brand, v.model]
            .filter(Boolean)
            .join(" • ");
    };

    const getRouteName = (code) => {
        const r = routesData.find((x) => x.code === code);
        return r ? r.name : code;
    };

    const getCarName = (code) => {
        const c = cars.find((x) => x.code === code);
        return c ? c.name_vi : code;
    };

    const openAssignModal = (b) =>
        setSelectedBooking({
            ...b,
            driver_id: b.driver_id ?? "",
            vehicle_id: b.vehicle_id ?? "",
        });

    /* ============================================================
       SAVE ASSIGN (KHÔNG THAY ĐỔI LOGIC)
    ============================================================ */
    async function handleSaveAssign() {
        if (!selectedBooking) return;
        setSaving(true);

        const bookingId = selectedBooking.id;
        const driverId = selectedBooking.driver_id || null;
        const vehicleId = selectedBooking.vehicle_id || null;

        const { data: existing } = await supabase
            .from("driver_assignments")
            .select("*")
            .eq("booking_id", bookingId)
            .maybeSingle();

        let commission = 0;
        if (driverId) {
            const { data } = await supabase
                .from("drivers")
                .select("commission_rate")
                .eq("id", driverId)
                .single();

            commission = Number(data?.commission_rate ?? 0);
        }

        const total = selectedBooking.total_price || 0;
        const toll_fees = existing?.toll_fees || 0;
        const driver_pay = driverId
            ? Math.round((total - toll_fees) * (commission / 100))
            : 0;

        const company_profit = total - driver_pay - toll_fees;

        let error;
        if (!existing) {
            error = (
                await supabase.from("driver_assignments").insert({
                    booking_id: bookingId,
                    driver_id: driverId,
                    vehicle_id: vehicleId,
                    driver_pay,
                    company_profit,
                    status: driverId ? "assigned" : "unassigned",
                })
            ).error;
        } else {
            error = (
                await supabase
                    .from("driver_assignments")
                    .update({
                        driver_id: driverId,
                        vehicle_id: vehicleId,
                        driver_pay,
                        company_profit,
                        status: driverId ? "assigned" : "unassigned",
                    })
                    .eq("booking_id", bookingId)
            ).error;
        }

        if (error) {
            showToast("Không thể lưu!", "error");
            setSaving(false);
            return;
        }

        await supabase
            .from("bookings")
            .update({ driver_id: driverId, vehicle_id: vehicleId })
            .eq("id", bookingId);

        setSaving(false);
        setSelectedBooking(null);
        showToast("Đã lưu phân công!");

        loadBookings();
    }

    /* ============================================================
       CALENDAR BUILD
    ============================================================ */
    const todayStr = formatLocalDate(new Date());
    const days = buildCalendarDays(currentMonth);

    const bookingsByDate = {};
    bookings.forEach((b) => {
        expandDates(b).forEach((dayStr) => {
            if (!bookingsByDate[dayStr]) bookingsByDate[dayStr] = [];
            bookingsByDate[dayStr].push({
                ...b,
                isStart: dayStr === b.date,
                isEnd: b.return_date ? dayStr === b.return_date : true,
                multi: expandDates(b).length > 1,
            });
        });
    });

    const monthLabel = currentMonth.toLocaleDateString("vi-VN", {
        month: "long",
        year: "numeric",
    });

    /* ============================================================
       RENDER UI
    ============================================================ */

    return (
        <div className="p-4 text-slate-100 w-full mx-auto pb-20">
            <h1 className="text-2xl font-bold mb-2">Calendar phân công chuyến</h1>

            <div className="flex justify-center items-center gap-4 mb-4">
                <button
                    onClick={() =>
                        setCurrentMonth((prev) => {
                            const d = new Date(prev);
                            d.setMonth(d.getMonth() - 1);
                            return new Date(d.getFullYear(), d.getMonth(), 1);
                        })
                    }
                    className="p-2 rounded bg-slate-700"
                >
                    <HiChevronLeft />
                </button>

                <div className="text-lg font-semibold">{monthLabel}</div>

                <button
                    onClick={() =>
                        setCurrentMonth((prev) => {
                            const d = new Date(prev);
                            d.setMonth(d.getMonth() + 1);
                            return new Date(d.getFullYear(), d.getMonth(), 1);
                        })
                    }
                    className="p-2 rounded bg-slate-700"
                >
                    <HiChevronRight />
                </button>
            </div>

            {/* CALENDAR GRID */}
            <div className="grid grid-cols-7 bg-[#0a0d1a] rounded-xl overflow-hidden border border-slate-700 w-full">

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
                                className="h-[95px] bg-[#0c1322]/40 border-r border-b border-slate-700"
                            />
                        );

                    const dateStr = formatLocalDate(day);
                    const list = bookingsByDate[dateStr] || [];
                    const isToday = dateStr === todayStr;

                    return (
                        <div
                            key={dateStr}
                            className="border-r border-b border-slate-700 px-2 pt-2 bg-[#0c1322]"
                        >
                            <div className="w-full flex justify-center mb-1">
                                <div
                                    className={`w-7 h-7 flex items-center justify-center rounded-full text-xs ${isToday
                                        ? "bg-blue-500 text-white"
                                        : "text-slate-300"
                                        }`}
                                >
                                    {day.getDate()}
                                </div>
                            </div>

                            <div className="space-y-1">
                                {list.map((b) => {
                                    const isAssigned = assignedMap[b.id] === true; // ⭐ CHECK

                                    return (
                                        <button
                                            key={b.id}
                                            onClick={() => openAssignModal(b)}
                                            className={`w-full px-2 py-1 text-[10px] text-left rounded border
                                                ${isAssigned
                                                    ? "bg-slate-800/80 border-slate-700/70"
                                                    : "bg-red-900/40 border-red-500/50 text-red-300"
                                                }
                                                ${b.isStart ? "rounded-l-lg border-l-4 border-l-emerald-400" : ""}
                                                ${b.isEnd ? "rounded-r-lg border-r-4 border-r-emerald-400" : ""}
                                                hover:bg-slate-700/80
                                            `}
                                        >
                                            <div className="flex items-center gap-1">
                                                <span className="font-mono text-[9px] text-sky-300 truncate">
                                                    {b.booking_code || "—"}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <span className="text-emerald-300 font-semibold">
                                                    {b.time}
                                                </span>
                                                <span className="truncate flex-1">
                                                    {getRouteName(b.route)}
                                                </span>
                                            </div>

                                            <div className="truncate text-slate-400">
                                                {getDriverName(b.driver_id)}
                                            </div>
                                        </button>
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

            {/* TOAST */}
            {toast && (
                <div
                    className={`fixed top-5 right-5 px-4 py-2 rounded shadow-lg text-white z-50 ${toast.type === "success"
                            ? "bg-green-600"
                            : "bg-red-600"
                        }`}
                >
                    {toast.message}
                </div>
            )}

            {/* LOADING */}
            {loading && (
                <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
                    <div className="w-12 h-12 border-4 border-white border-t-transparent rounded-full animate-spin" />
                </div>
            )}

            {/* MODAL PHÂN CÔNG */}
            {selectedBooking && (
                <div className="fixed inset-0 bg-black/50 flex justify-center items-center z-50">
                    <div className="bg-[#0d1326] p-5 rounded-xl w-[95%] max-w-[460px] border border-slate-700 relative">
                        {saving && (
                            <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-xl">
                                <div className="w-10 h-10 border-4 border-white border-t-transparent rounded-full animate-spin" />
                            </div>
                        )}

                        <h2 className="text-xl font-bold mb-3">Phân công chuyến</h2>

                        <div className="p-3 border border-slate-700 rounded-lg bg-[#10182f]">
                            {selectedBooking.booking_code && (
                                <div className="text-xs font-mono text-sky-300 mb-1">
                                    Mã booking: {selectedBooking.booking_code}
                                </div>
                            )}
                            <div className="font-semibold text-base">
                                {selectedBooking.full_name} —{" "}
                                {selectedBooking.phone}
                            </div>

                            <div className="text-slate-300 mt-1">
                                {getRouteName(selectedBooking.route)} •{" "}
                                {getCarName(selectedBooking.car_type)}
                            </div>

                            <div className="text-slate-400 text-sm mt-1">
                                Đi: {formatDateVN(selectedBooking.date)} •{" "}
                                {selectedBooking.time}
                                {selectedBooking.return_date
                                    ? ` • Về: ${formatDateVN(
                                        selectedBooking.return_date
                                    )}`
                                    : ""}
                            </div>
                        </div>

                        {/* DRIVER */}
                        <div className="mt-3">
                            <label className="text-sm text-slate-300">
                                Tài xế
                            </label>
                            <select
                                value={selectedBooking.driver_id}
                                onChange={(e) =>
                                    setSelectedBooking({
                                        ...selectedBooking,
                                        driver_id: e.target.value,
                                    })
                                }
                                className="w-full p-2 rounded bg-[#0c1322] border border-slate-600 mt-1"
                            >
                                <option value="">— Chưa phân công —</option>
                                {drivers.map((d) => (
                                    <option key={d.id} value={d.id}>
                                        {d.full_name} • {d.phone}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* VEHICLE */}
                        <div className="mt-3">
                            <label className="text-sm text-slate-300">
                                Xe
                            </label>
                            <select
                                value={selectedBooking.vehicle_id}
                                onChange={(e) =>
                                    setSelectedBooking({
                                        ...selectedBooking,
                                        vehicle_id: e.target.value,
                                    })
                                }
                                className="w-full p-2 rounded bg-[#0c1322] border border-slate-600 mt-1"
                            >
                                <option value="">— Chưa gán xe —</option>
                                {vehicles.map((v) => (
                                    <option key={v.id} value={v.id}>
                                        {v.plate_number} • {v.brand}{" "}
                                        {v.model}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* CONFLICT WARNING */}
                        {conflicts.length > 0 && (
                            <div className="mt-3 p-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs space-y-1">
                                <div className="font-bold">⚠ Cảnh báo xung đột lịch:</div>
                                {conflicts.map((c, idx) => (
                                    <div key={idx}>• {c}</div>
                                ))}
                            </div>
                        )}

                        <div className="flex flex-wrap justify-between items-center gap-2 mt-5">
                            <button
                                onClick={handleNotifyDriver}
                                disabled={notifying || !selectedBooking.driver_id}
                                className="px-3 py-2 bg-emerald-700 hover:bg-emerald-600 rounded-lg text-xs disabled:opacity-50"
                            >
                                {notifying ? "Đang gửi..." : "Gửi thông báo tài xế"}
                            </button>

                            <div className="flex gap-2">
                                <button
                                    onClick={() => setSelectedBooking(null)}
                                    className="px-4 py-2 bg-slate-600 rounded-lg text-sm"
                                >
                                    Đóng
                                </button>

                                <button
                                    onClick={handleSaveAssign}
                                    className="px-4 py-2 bg-blue-600 rounded-lg hover:bg-blue-500 text-sm"
                                >
                                    Lưu phân công
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
