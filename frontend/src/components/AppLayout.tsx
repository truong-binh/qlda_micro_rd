import { useEffect, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { BRAND } from "../brand";
import {
      readThemeChoice,
      resolveTheme,
      setThemeChoice,
      watchSystemTheme,
} from "../theme";

// Icon mặt trời / mặt trăng cho nút đổi chủ đề (vẽ thẳng bằng SVG, không thư viện).
function ThemeIcon({ dark }: { dark: boolean }) {
      return dark ? (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
            </svg>
      ) : (
            <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  aria-hidden="true"
            >
                  <circle cx="12" cy="12" r="4.2" />
                  <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.1 5.1l1.4 1.4M17.5 17.5l1.4 1.4M18.9 5.1l-1.4 1.4M6.5 17.5l-1.4 1.4" />
            </svg>
      );
}

export function AppLayout() {
      const location = useLocation();
      const navigate = useNavigate();
      const { user, isGuest, logout, elevate } = useAuth();
      const path = location.pathname;
      const onProjects = path === "/" || path.startsWith("/projects/");
      const onReport = path.startsWith("/report");
      const onMilestone = path.startsWith("/milestone");
      const onWorkflow = path.startsWith("/workflow-map");
      const onPic = path.startsWith("/pic-members");
      const onFeedback = path.startsWith("/feedback");

      // Chủ đề đang hiển thị. Mặc định theo hệ điều hành cho tới khi người dùng
      // tự bấm nút — lúc đó lựa chọn được ghi nhớ trong localStorage.
      const [theme, setTheme] = useState<"light" | "dark">(() =>
            resolveTheme(readThemeChoice()),
      );

      useEffect(() => {
            const stop = watchSystemTheme();
            return stop;
      }, []);

      function toggleTheme() {
            const next = theme === "dark" ? "light" : "dark";
            setThemeChoice(next);
            setTheme(next);
      }

      function handleLogout() {
            logout();
            navigate("/login", { replace: true });
      }

      async function handleElevate() {
            const code = window.prompt("Nhập mã quản lý để mở quyền sửa tất cả:");
            if (!code) return;
            try {
                  await elevate(code.trim());
            } catch (err) {
                  window.alert((err as Error).message);
            }
      }

      const roleLabel =
            user?.role === "manager"
                  ? "Quản lý · sửa tất cả"
                  : user?.role === "PIC"
                    ? `PIC · ${user.picName || ""}`
                    : "Chỉ xem";
      const roleClass =
            user?.role === "manager"
                  ? "role-manager"
                  : user?.role === "PIC"
                    ? "role-PIC"
                    : "role-viewer";

      // Chữ cái đầu cho avatar tròn: lấy từ tên PIC, không có thì lấy từ email.
      const avatarLetter = (
            user?.picName?.trim() ||
            user?.email?.trim() ||
            (isGuest ? "K" : "?")
      )
            .charAt(0)
            .toUpperCase();

      // Điều hướng: khai báo 1 chỗ rồi render, khỏi lặp 6 lần <Link>.
      const navItems = [
            { to: "/", label: "Các dự án", show: !isGuest, active: onProjects },
            { to: "/report", label: "Báo cáo", show: !isGuest, active: onReport },
            { to: "/milestone", label: "Milestone", show: !isGuest, active: onMilestone },
            { to: "/workflow-map", label: "Sơ đồ bước", show: !isGuest, active: onWorkflow },
            { to: "/pic-members", label: "PIC", show: user?.role === "manager", active: onPic },
            { to: "/feedback", label: "Feedback", show: user?.role === "manager", active: onFeedback },
      ].filter((item) => item.show);

      return (
            <>
                  <header className="appbar">
                        <div className="appbar-inner">
                              <Link to={isGuest ? "/milestone" : "/"} className="brand">
                                    <img
                                          className="brand-logo"
                                          src={BRAND.logoUrl}
                                          alt={BRAND.company}
                                    />
                                    <span className="brand-text">
                                          <span className="brand-title">
                                                {BRAND.title}
                                          </span>
                                          <span className="brand-sub">
                                                27 bước · 7 nhánh A–G · ngày dự
                                                kiến tự tính theo dependency
                                          </span>
                                    </span>
                              </Link>

                              {/* Khách chỉ xem: giấu hết điều hướng, chỉ còn Thoát. */}
                              {navItems.length > 0 && (
                                    <nav className="nav-tabs">
                                          {navItems.map((item) => (
                                                <Link
                                                      key={item.to}
                                                      to={item.to}
                                                      className={`nav-tab ${item.active ? "active" : ""}`}
                                                >
                                                      {item.label}
                                                </Link>
                                          ))}
                                    </nav>
                              )}

                              <div className="toolbar">
                                    <button
                                          type="button"
                                          className="btn ghost icon-btn"
                                          onClick={toggleTheme}
                                          title={
                                                theme === "dark"
                                                      ? "Đang ở chế độ tối — bấm để chuyển sáng"
                                                      : "Đang ở chế độ sáng — bấm để chuyển tối"
                                          }
                                          aria-label="Đổi chế độ sáng/tối"
                                    >
                                          <ThemeIcon dark={theme === "dark"} />
                                    </button>
                                    {user && (
                                          <span
                                                className="user-chip"
                                                title={user.email || undefined}
                                          >
                                                <span
                                                      className="user-avatar"
                                                      aria-hidden="true"
                                                >
                                                      {avatarLetter}
                                                </span>
                                                <span className="user-email">
                                                      {user.email ||
                                                            (isGuest ? "Khách" : "")}
                                                </span>
                                                <span
                                                      className={`role-badge ${roleClass}`}
                                                >
                                                      {roleLabel}
                                                </span>
                                          </span>
                                    )}
                                    {user && user.role !== "manager" && !isGuest && (
                                          <button
                                                className="btn ghost"
                                                onClick={() => void handleElevate()}
                                          >
                                                Quản lý
                                          </button>
                                    )}
                                    <button
                                          className="btn ghost"
                                          onClick={handleLogout}
                                    >
                                          {isGuest ? "Đăng nhập" : "Đăng xuất"}
                                    </button>
                              </div>
                        </div>
                  </header>
                  <main>
                        <Outlet />
                  </main>
            </>
      );
}
