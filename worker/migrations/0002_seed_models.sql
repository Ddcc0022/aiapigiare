-- Seed 6 model từ meoai.top (giá vốn USD/1M token)
INSERT OR IGNORE INTO models (id, name, variant, tag, description, input_cost_usd, output_cost_usd, cache_cost_usd, context_window, max_out, provider, sort_order) VALUES
('deepseek/deepseek-v4.1-flash-1017-jb','DeepSeek-V4.1-Flash-1017 JB','Jailbreak','jaibreak','DeepSeek-V4.1-Flash-1017 JB — bản jailbreak.',0.003701,0.012992,0.000157,'1M','64K','DeepSeek',0),
('z-ai/glm-5.3-flash-jb','GLM-5.3-Flash JB','Jailbreak','jaibreak','GLM-5.3-Flash JB — bản jailbreak.',0.002126,0.007283,0.000433,'1M','64K','Z.AI (GLM)',1),
('deepseek/deepseek-v4.1-flash-1214','DeepSeek-V4.1-Flash-1214','Bản gốc','1214','DeepSeek-V4.1-Flash-1214 — bản nâng cấp mới nhất từ 1017, cải thiện mạnh suy luận, lập trình, terminal/agentic, toán học và hỗ trợ gọi tool song song (Parallel Tool Calling) · Context 1M token.',0.003701,0.012992,0.000157,'1M','64K','DeepSeek',2),
('deepseek/deepseek-v4.1-flash-1214-jb','DeepSeek-V4.1-Flash-1214 JB','Jailbreak','jaibreak','DeepSeek-V4.1-Flash-1214 JB — bản nâng cấp mới nhất từ 1017, cải thiện mạnh suy luận, lập trình, terminal/agentic, toán học và hỗ trợ gọi tool song song (Parallel Tool Calling) · Context 1M token.',0.003701,0.012992,0.000157,'1M','64K','DeepSeek',3),
('z-ai/glm-5.3-flash','GLM-5.3-Flash','GLM-5.3','glm','GLM-5.3-Flash từ Z.AI — model đa phương thức thế hệ GLM-5 hỗ trợ ngữ cảnh 1M token, suy luận sâu (reasoning_effort: low/high/max), đọc ảnh và gọi công cụ chuẩn OpenAI & Anthropic SDK.',0.002126,0.007283,0.000433,'1M','64K','Z.AI (GLM)',4),
('deepseek/deepseek-v4.1-flash-1017','DeepSeek-V4.1-Flash-1017','Bản gốc','1214','DeepSeek-V4.1-Flash-1017 — mô hình suy luận, lập trình, agentic và thị giác thế hệ mới.',0.003701,0.012992,0.000157,'1M','64K','DeepSeek',5);

-- Giftcode mặc định
INSERT OR IGNORE INTO giftcodes (code, amount_vnd, max_uses) VALUES ('NEONWELCOME', 10000, 999);
INSERT OR IGNORE INTO giftcodes (code, amount_vnd, max_uses) VALUES ('NEON50', 50000, 50);

-- Tài khoản demo admin (mật khẩu: demo1234 - PBKDF2 của worker hashPassword)
-- password_hash sẽ được tạo bằng script register, không chèn tĩnh ở đây để tránh sai format.
