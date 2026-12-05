import { AxiosInstance } from 'axios';

export interface OwnerDrawing {
  id: number;
  amount: number;
  description: string | null;
  drawing_date: string;
  recorded_by: string;
  created_at: string;
}

export interface OwnerDrawingSummary {
  total_amount: number;
  count: number;
}

export function createOwnerDrawingsApi(api: AxiosInstance) {
  return {
    list: (params?: Record<string, any>) => api.get<OwnerDrawing[]>('/owner-drawings', { params }),
    getById: (id: number) => api.get<OwnerDrawing>(`/owner-drawings/${id}`),
    create: (data: { amount: number; description?: string; drawing_date?: string }) =>
      api.post<OwnerDrawing>('/owner-drawings', data),
    delete: (id: number) => api.delete<OwnerDrawing>(`/owner-drawings/${id}`),
    getSummary: (params?: Record<string, any>) => api.get<OwnerDrawingSummary>('/owner-drawings/summary', { params }),
  };
}
