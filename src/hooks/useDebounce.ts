import { useState, useEffect } from 'react';

/**
 * Hook useDebounce: Hoãn cập nhật giá trị cho đến khi hết khoảng delay (ms)
 * Thường dùng để hạn chế số lần gọi API khi người dùng đang nhập liệu hoặc kéo thanh trượt
 */
export function useDebounce<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value);
    }, delay);

    return () => {
      clearTimeout(handler);
    };
  }, [value, delay]);

  return debouncedValue;
}

export default useDebounce;
