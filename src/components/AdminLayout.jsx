import { useState, useEffect } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { HiMenu, HiX } from "react-icons/hi";
import { supabase } from "../lib/supabase";

export default function AdminLayout({ children }) {
  const navigate = useNavigate();
  const [openMenu, setOpenMenu] = useState(false);

  /* ============================================================
     ⭐ LOCK BACKGROUND SCROLL WHEN MOBILE SIDEBAR OPEN
  ============================================================ */
  useEffect(() => {
    const html = document.documentElement;

    if (openMenu) html.classList.add("overflow-hidden");
    else html.classList.remove("overflow-hidden");

    return () => html.classList.remove("overflow-hidden");
  }, [openMenu]);

  /* ============================================================
     ⭐ LOGOUT
  ============================================================ */
  const handleLogout = async () => {
    await supabase.auth.signOut();

    localStorage.clear();
    sessionStorage.clear();

    // Clear PWA cache
    if (window.caches) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }

    // Clear IndexedDB
    if (window.indexedDB) {
      try {
        const dbs = await window.indexedDB.databases();
        dbs.forEach((db) => window.indexedDB.deleteDatabase(db.name));
      } catch (e) {}
    }

    navigate("/admin/login");
    setTimeout(() => window.location.reload(), 200);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col lg:flex-row">

      {/* ⭐ MOBILE HEADER — FIXED, NO SCROLL */}
      <div className="
        lg:hidden flex items-center justify-between px-4 py-3 
        border-b border-slate-800 bg-slate-900/60 backdrop-blur
        sticky top-0 z-[500]
      ">
        <button onClick={() => setOpenMenu(true)}>
          <HiMenu size={28} />
        </button>

        <span className="text-lg font-semibold">TMP Travel Backoffice</span>

        <button onClick={handleLogout} className="text-red-400 font-medium">
          Logout
        </button>
      </div>

      {/* ⭐ DESKTOP SIDEBAR — FIXED LEFT, NO SCROLL */}
      <aside
        className="
          hidden lg:flex lg:flex-col 
          w-64 h-screen 
          border-r border-slate-800 bg-slate-950
          sticky top-0
        "
      >
        <Sidebar onLogout={handleLogout} />
      </aside>

      {/* ⭐ MOBILE SIDEBAR OVERLAY */}
      {openMenu && (
        <div
          className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setOpenMenu(false)}
        ></div>
      )}

      {/* ⭐ MOBILE SIDEBAR */}
      <aside
        className={`
          fixed left-0 top-0 w-64 h-full bg-slate-900 z-50 
          transform transition-transform duration-300 ease-out lg:hidden shadow-xl
          overscroll-contain overflow-y-auto
          ${openMenu ? "translate-x-0" : "-translate-x-full"}
        `}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700 bg-slate-900">
          <span className="text-lg font-semibold">Menu</span>
          <button onClick={() => setOpenMenu(false)}>
            <HiX size={28} />
          </button>
        </div>

        <Sidebar closeMenu={() => setOpenMenu(false)} />
      </aside>

      {/* ⭐ MAIN CONTENT */}
      <main className="flex-1 w-full p-6 bg-gradient-to-br from-slate-950 to-slate-900 min-h-screen">
        {children}
      </main>
    </div>
  );
}

/* ============================================================
   ⭐ SIDEBAR COMPONENT — SCROLLABLE MENU
============================================================ */
function Sidebar({ closeMenu, onLogout }) {
  const handleClick = () => {
    if (closeMenu) closeMenu();
  };

  const linkClass = ({ isActive }) =>
    `block px-3 py-2 rounded text-sm transition 
     ${isActive ? "bg-slate-800 text-white" : "text-slate-300 hover:bg-slate-900"}`;

  return (
    <nav className="flex flex-col p-4 gap-2 overflow-y-auto flex-1">

      {/* ⭐ DESKTOP HEADER (FIXED INSIDE SIDEBAR) */}
      {onLogout && (
        <div className="
          hidden lg:flex items-center justify-between mb-4 
          sticky top-0 bg-slate-950 pb-3 z-10 border-b border-slate-800
        ">
          <div className="text-xl font-semibold">TMP Travel Backoffice</div>

          <button
            onClick={onLogout}
            className="px-2 py-1 text-xs bg-red-600 rounded hover:bg-red-500"
          >
            Logout
          </button>
        </div>
      )}

      {/* ⭐ MOBILE HEADER (NO LOGOUT BUTTON) */}
      {!onLogout && (
        <div className="text-xl font-semibold mb-4">
          TMP Travel Backoffice
        </div>
      )}
      
      <NavLink to="/admin/dashboard" className={linkClass} onClick={handleClick}>
        Tổng quan
      </NavLink>
      <NavLink to="/admin/bookings" className={linkClass} onClick={handleClick}>
        Quản lý Booking
      </NavLink>
      <NavLink to="/admin/reconciliation" className={linkClass} onClick={handleClick}>
        Đối soát thu tiền
      </NavLink>
      <NavLink to="/admin/customers" className={linkClass} onClick={handleClick}>
        Khách hàng
      </NavLink>
      <NavLink to="/admin/trip-log" className={linkClass} onClick={handleClick}>
        Nhật ký & Lương chi tiết
      </NavLink>
      
      <NavLink to="/admin/schedule" className={linkClass} onClick={handleClick}>
        Calendar phân công
      </NavLink>

      <NavLink to="/admin/driver-salary" className={linkClass} onClick={handleClick}>
        Lương tài xế
      </NavLink>
      <NavLink to="/admin/business-report" className={linkClass} onClick={handleClick}>
        Báo cáo kinh doanh tổng hợp
      </NavLink>
      <NavLink to="/admin/revenue" className={linkClass} onClick={handleClick}>
        Báo cáo doanh thu
      </NavLink>

      <NavLink to="/admin/routes" className={linkClass} onClick={handleClick}>
        Tuyến đường & Giá
      </NavLink>

      <NavLink to="/admin/cars" className={linkClass} onClick={handleClick}>
        Quản lý loại xe
      </NavLink>

      <NavLink to="/admin/drivers" className={linkClass} onClick={handleClick}>
        Quản lý tài xế
      </NavLink>

      <NavLink to="/admin/vehicles" className={linkClass} onClick={handleClick}>
        Quản lý xe công ty
      </NavLink>

      

      <NavLink to="/admin/taxi-driver" className={linkClass} onClick={handleClick}>
        Quản lý tài xế taxi
      </NavLink>

      <NavLink to="/admin/taxi" className={linkClass} onClick={handleClick}>
        Báo cáo doanh thu Taxi
      </NavLink>

      <div className="pt-2 mt-2 border-t border-slate-800 space-y-2">
        <NavLink to="/admin/audit-logs" className={linkClass} onClick={handleClick}>
          Nhật ký thao tác
        </NavLink>
        <NavLink to="/admin/users" className={linkClass} onClick={handleClick}>
          Phân quyền người dùng
        </NavLink>
      </div>
    </nav>
  );
}
