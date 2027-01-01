// Auth forms (login/register) — AIApiGiare
(function () {
  const errBox = document.getElementById("authError");
  const OAUTH_ERRORS = {
    google_not_configured: "Đăng nhập Google chưa được cấu hình. Chủ web cần tạo OAuth Client ID (Google Cloud Console) rồi thêm GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET (xem HUONG-DAN-GOOGLE-OAUTH.md). Trong lúc chờ, dùng form Gmail + mật khẩu bên dưới.",
    google_cancelled: "Bạn đã hủy đăng nhập bằng Google.",
    google_state_invalid: "Phiên xác thực đã hết hạn. Vui lòng thử lại.",
    google_token_failed: "Không thể xác thực. Vui lòng dùng chức năng Quên mật khẩu để đặt mật khẩu mới.",
    google_profile_failed: "Không lấy được thông tin email.",
    account_suspended: "Tài khoản của bạn đã bị tạm khóa. Vui lòng liên hệ quản trị viên.",
    registration_disabled: "Hệ thống hiện đang tạm đóng đăng ký tài khoản mới.",
    gmail_only: "Hệ thống chỉ cho phép đăng nhập bằng tài khoản @gmail.com. Mọi email khác đều bị chặn ngay lập tức.",
    email_unverified: "Email Google của bạn chưa được xác minh. Vui lòng xác minh trước khi đăng nhập.",
  };
  const params = new URLSearchParams(location.search);
  const errCode = params.get("error");
  if (errCode && OAUTH_ERRORS[errCode] && errBox) {
    errBox.textContent = OAUTH_ERRORS[errCode];
    errBox.classList.add("show");
  }

  const toggle = document.getElementById("togglePw");
  if (toggle) {
    const pw = document.getElementById("password");
    toggle.addEventListener("click", () => { pw.type = pw.type === "password" ? "text" : "password"; });
  }

  // Kiểm tra Google OAuth đã cấu hình chưa -> hiện ghi chú demo
  fetch("/api/auth/google/status").then((r) => r.json()).then((s) => {
    if (!s.configured) {
      document.querySelectorAll(".btn-google").forEach((b) => {
        const note = document.createElement("div");
        note.className = "goog-hint";
        note.textContent = "Chế độ DEMO OAuth: chưa có GOOGLE_CLIENT_ID — sẽ tạo tài khoản Google giả để test luồng.";
        b.insertAdjacentElement("afterend", note);
      });
    }
  }).catch(() => {});

  function showError(msg) { if (!errBox) return; errBox.textContent = msg; errBox.classList.add("show"); }

  const loginForm = document.getElementById("loginForm");
  if (loginForm) {
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = document.getElementById("email").value.trim();
      const password = document.getElementById("password").value;
      if (!/@gmail\.com$/i.test(email)) { showError(OAUTH_ERRORS.gmail_only); return; }
      try {
        const res = await fetch("/api/auth/login", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password, remember: document.getElementById("remember").checked }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { showError(data.error || "Đăng nhập thất bại."); return; }
        location.href = "/dashboard";
      } catch { showError("Không kết nối được máy chủ."); }
    });
  }

  const regForm = document.getElementById("registerForm");
  if (regForm) {
    regForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = document.getElementById("name").value.trim();
      const email = document.getElementById("email").value.trim();
      const password = document.getElementById("password").value;
      const password2 = document.getElementById("password2").value;
      if (!/@gmail\.com$/i.test(email)) { showError(OAUTH_ERRORS.gmail_only); return; }
      if (password !== password2) { showError("Mật khẩu nhập lại không khớp."); return; }
      try {
        const res = await fetch("/api/auth/register", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, email, password }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { showError(data.error || "Đăng ký thất bại."); return; }
        location.href = "/dashboard";
      } catch { showError("Không kết nối được máy chủ."); }
    });
  }
})();


