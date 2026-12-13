// Chủ đề sáng/tối. Nguồn sự thật là thuộc tính data-theme trên <html>:
// CSS chỉ biết 'light' | 'dark' (xem styles/tokens.css), còn 'system' được quy
// về 1 trong 2 ở đây. Lựa chọn lưu trong localStorage để lần sau mở lại vẫn đúng.
//
// Lần sơn đầu tiên do đoạn script nhỏ trong index.html lo (chạy trước khi React
// mount) -> không bị "chớp trắng" khi tải trang ở chế độ tối.

export type ThemeChoice = 'light' | 'dark' | 'system'

export const THEME_KEY = 'feelex-theme'

function prefersDark() {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
}

export function readThemeChoice(): ThemeChoice {
  const saved = localStorage.getItem(THEME_KEY)
  return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system'
}

// Chủ đề ĐANG hiển thị (đã quy 'system' về sáng/tối).
export function resolveTheme(choice: ThemeChoice): 'light' | 'dark' {
  if (choice === 'system') return prefersDark() ? 'dark' : 'light'
  return choice
}

export function applyTheme(choice: ThemeChoice) {
  document.documentElement.dataset.theme = resolveTheme(choice)
}

export function setThemeChoice(choice: ThemeChoice) {
  if (choice === 'system') localStorage.removeItem(THEME_KEY)
  else localStorage.setItem(THEME_KEY, choice)
  applyTheme(choice)
}

// Đang để 'system' thì phải đổi theo khi người dùng đổi cài đặt của máy.
export function watchSystemTheme() {
  const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
  if (!mq) return () => {}
  const onChange = () => {
    if (readThemeChoice() === 'system') applyTheme('system')
  }
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}
