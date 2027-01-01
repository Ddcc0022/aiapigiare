# HUGGING FACE SPACES — Docker (free 24/7, KHÔNG ngủ)
# 1) Vào https://huggingface.co/new-space -> Space name: aiapigiare -> SDK: Docker -> hardware: CPU basic (free)
# 2) Upload toàn bộ thư mục này (hoặc push git):
#    git clone https://huggingface.co/spaces/<user>/aiapigiare
#    copy * vào -> git add . -> git commit -> git push
# 3) Vào Settings -> Repository secrets (Variables and secrets), thêm:
#    MEOAI_API_KEY=meo_live_...
#    DEMO_MODE=0
#    MEOAI_BASE_URL=https://api.meoai.top/v1
#    JWT_SECRET=...
#    WEBHOOK_SECRET=...
#    ADMIN_EMAIL=...
#    GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET (nếu bật OAuth)
#    PUBLIC_BASE_URL=https://<user>-aiapigiare.hf.space
#    GOOGLE_REDIRECT_URI=https://<user>-aiapigiare.hf.space/api/auth/google/callback
# 4) HF Space tự expose CỔNG 7860 (bắt buộc!) -> xem Dockerfile.hf
# 5) Chú ý: dữ liệu SQLite trong container sẽ mất khi Space restart.
#    Bạn cần persist: gắn dataset/volume (HF Persistent Storage) hoặc dùng Turso/Postgres cho production thật.
