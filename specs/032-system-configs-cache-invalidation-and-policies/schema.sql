-- Spec 032: Seed idempotent cho chat_persona & contract_policy_* trong public.system_configs
INSERT INTO public.system_configs (key, value, description)
VALUES
  (
    'chat_persona',
    '{"assistantPronoun":"Mình","userPronoun":"Bạn"}'::jsonb,
    'Xưng hô mặc định giữa trợ lý CivicLaw AI và công dân khi câu hỏi trung tính'
  ),
  (
    'contract_policy_labor',
    '{
      "category": "labor",
      "title": "Chính sách Hợp đồng Lao động theo Bộ luật Lao động 2019",
      "limits": [
        {
          "metric": "probation_days",
          "threshold": 60,
          "unit": "days",
          "statutoryCitation": "Khoản 2 Điều 25 Bộ luật Lao động 2019",
          "reasonTemplate": "Thời gian thử việc phát hiện ({value} ngày) vượt quá mức tối đa không quá {threshold} ngày theo quy định tại {citation}.",
          "suggestedWordingTemplate": "Đề nghị sửa đổi thời gian thử việc thành tối đa không quá {threshold} ngày theo quy định tại {citation}."
        },
        {
          "metric": "probation_salary_min",
          "threshold": 85,
          "unit": "percent",
          "statutoryCitation": "Điều 26 Bộ luật Lao động 2019",
          "reasonTemplate": "Tiền lương thử việc ({value}% mức lương chính thức) thấp hơn mức tối thiểu {threshold}% theo quy định tại {citation}.",
          "suggestedWordingTemplate": "Đề nghị điều chỉnh tiền lương trong thời gian thử việc ít nhất bằng {threshold}% mức lương của công việc đó theo {citation}."
        }
      ],
      "prohibitions": [],
      "mandatoryClauses": []
    }'::jsonb,
    'Chính sách kiểm toán hợp đồng lao động (Bộ luật Lao động 2019)'
  ),
  (
    'contract_policy_rental',
    '{
      "category": "rental",
      "title": "Chính sách Hợp đồng Thuê nhà theo Luật Nhà ở 2023",
      "limits": [
        {
          "metric": "rental_notice_min_days",
          "threshold": 30,
          "unit": "days",
          "statutoryCitation": "Khoản 4 Điều 172 Luật Nhà ở 2023",
          "reasonTemplate": "Thời hạn báo trước hoặc yêu cầu dọn đi ({value} ngày) ngắn hơn mức tối thiểu {threshold} ngày khi đơn phương chấm dứt hợp đồng thuê nhà theo {citation}.",
          "suggestedWordingTemplate": "Kính đề nghị sửa đổi: Bên đơn phương chấm dứt hợp đồng thuê nhà ở phải thông báo cho bên kia biết trước ít nhất {threshold} ngày theo quy định tại {citation}."
        }
      ],
      "prohibitions": [],
      "mandatoryClauses": []
    }'::jsonb,
    'Chính sách kiểm toán hợp đồng thuê nhà ở (Luật Nhà ở 2023)'
  ),
  (
    'contract_policy_civil',
    '{
      "category": "civil_loan",
      "title": "Chính sách Hợp đồng Vay nợ theo Bộ luật Dân sự 2015",
      "limits": [
        {
          "metric": "loan_interest_annual",
          "threshold": 20,
          "unit": "percent",
          "statutoryCitation": "Khoản 1 Điều 468 Bộ luật Dân sự 2015",
          "reasonTemplate": "Mức lãi suất thỏa thuận ({value}%/năm) vượt quá trần quy định không được vượt quá {threshold}%/năm của khoản tiền vay theo {citation}.",
          "suggestedWordingTemplate": "Đề nghị điều chỉnh mức lãi suất vay không vượt quá {threshold}%/năm theo quy định tại {citation}."
        }
      ],
      "prohibitions": [],
      "mandatoryClauses": []
    }'::jsonb,
    'Chính sách kiểm toán hợp đồng dân sự / vay nợ (Bộ luật Dân sự 2015)'
  )
ON CONFLICT (key) DO NOTHING;
