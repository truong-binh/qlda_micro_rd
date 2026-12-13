import { useEffect, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'

// State "dính": giữ nguyên khi rời trang rồi quay lại (bấm vào 1 dự án rồi Back),
// hoặc khi F5. Lưu ở sessionStorage nên tự xoá lúc đóng tab — không sợ mở lại
// hôm sau vẫn còn bộ lọc cũ. Đổi sang localStorage nếu muốn nhớ vĩnh viễn.
export function useStickyState<T>(
  key: string,
  initial: T,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(key)
      return raw == null ? initial : (JSON.parse(raw) as T)
    } catch {
      return initial
    }
  })

  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(value))
    } catch {
      // Trình duyệt chặn storage / hết quota -> bỏ qua, chỉ mất tính năng nhớ.
    }
  }, [key, value])

  return [value, setValue]
}
