-- Spec 031: Cấu hình động giới hạn token đầu ra LLM (chống cắt cụt câu cuối & ngoặc trích dẫn lơ lửng)
INSERT INTO public.system_configs (key, value, description)
VALUES (
  'llm_max_output_tokens',
  '4096'::jsonb,
  'Giới hạn số token đầu ra tối đa của Gemini LLM khi tổng hợp câu trả lời (256..32768, mặc định 4096)'
)
ON CONFLICT (key) DO NOTHING;
