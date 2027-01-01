import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    include: ['specs/**/tests/**/*.test.ts'],
    exclude: ['specs/TEMPLATE/**', 'node_modules/**'],
    // Không tìm thấy test nào là lỗi, không phải lượt chạy xanh
    passWithNoTests: false,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './admin'),
    },
  },
});

