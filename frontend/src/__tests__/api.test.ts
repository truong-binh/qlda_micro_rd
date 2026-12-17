// FE-U: lớp gọi API của frontend — chỉ gọi API GATEWAY, xử lý lỗi thống nhất.
// fetch được thay bằng hàm giả ở RANH GIỚI HTTP (unit test frontend, không có backend).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, clearToken, getToken, setToken } from '../api'

type Call = { url: string; init: RequestInit }
let calls: Call[] = []

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

beforeEach(() => {
  calls = []
  localStorage.clear()
})
afterEach(() => vi.unstubAllGlobals())

describe('API client -> API Gateway', () => {
  it('FE-U01 gọi đúng URL gateway (bỏ "/" thừa), gửi JSON và Bearer token', async () => {
    mockFetch(200, { token: 't', user: { role: 'PIC' } })
    setToken('jwt-123')
    await api.verifyCode('a@b.vn', '123456')
    expect(calls[0].url).toBe('http://gateway.test:8080/api/auth/verify')
    const headers = calls[0].init.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer jwt-123')
    expect(headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ email: 'a@b.vn', code: '123456' })
  })

  it('FE-U02 lỗi nghiệp vụ: hiển thị đúng thông báo "error" trong body thống nhất của gateway/service', async () => {
    mockFetch(409, { error: 'Mã dự án "RD-1" đã tồn tại.', code: 'CONFLICT', requestId: 'r1' })
    await expect(api.verifyCode('a@b.vn', '1')).rejects.toThrow('Mã dự án "RD-1" đã tồn tại.')
  })

  it('FE-U03 service không khả dụng (503 từ gateway): thông báo thân thiện, không lộ chi tiết', async () => {
    mockFetch(503, { error: 'Dịch vụ workflow-service tạm thời không khả dụng, vui lòng thử lại sau', code: 'SERVICE_UNAVAILABLE' })
    await expect(api.me()).rejects.toThrow(/tạm thời không khả dụng/)
  })

  it('FE-U04 401 ở API nghiệp vụ -> xoá token + phát sự kiện auth:logout (về màn đăng nhập)', async () => {
    mockFetch(401, { error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn', code: 'UNAUTHORIZED' })
    setToken('expired')
    const onLogout = vi.fn()
    window.addEventListener('auth:logout', onLogout)
    await expect(api.listPicMembers()).rejects.toThrow(/hết hạn/)
    expect(getToken()).toBeNull()
    expect(onLogout).toHaveBeenCalledTimes(1)
    window.removeEventListener('auth:logout', onLogout)
  })

  it('FE-U05 401 ở API đăng nhập (sai mã) KHÔNG đăng xuất phiên hiện tại', async () => {
    mockFetch(401, { error: 'Sai', code: 'UNAUTHORIZED' })
    setToken('keep-me')
    await expect(api.verifyLarkCode('000000')).rejects.toThrow('Sai')
    expect(getToken()).toBe('keep-me')
  })

  it('FE-U06 mất kết nối tới gateway -> thông báo dễ hiểu thay vì "TypeError: Failed to fetch"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }))
    await expect(api.me()).rejects.toThrow(/Không kết nối được máy chủ \(API Gateway\)/)
  })

  it('FE-U07 body lỗi không phải JSON -> thông báo mặc định có mã HTTP', async () => {
    mockFetch(502, '<html>Bad gateway</html>')
    await expect(api.me()).rejects.toThrow('Request failed: 502')
  })

  it('FE-U08 token lưu/xoá trong localStorage', () => {
    setToken('abc')
    expect(getToken()).toBe('abc')
    clearToken()
    expect(getToken()).toBeNull()
  })
})
