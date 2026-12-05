import { AxiosInstance } from 'axios';
import { Booking, BookingActivityLog, PaymentSummary } from '../types';

export function createBookingsApi(api: AxiosInstance) {
  return {
    // Basic CRUD
    getAll: (params?: { search?: string }) =>
      api.get<Booking[]>('/bookings', { params }),
    getById: (id: number) => api.get<Booking>(`/bookings/${id}`),
    create: (data: any) => api.post<Booking>('/bookings', data),
    update: (id: number, data: Partial<Booking>) => 
      api.put<Booking>(`/bookings/${id}`, data),
    delete: (id: number) => api.delete(`/bookings/${id}`),
    deleteByUser: (userId: number) => api.delete<{ message: string; deleted_count: number }>(`/bookings/by-user/${userId}`),
    previewByDateRange: (startDate: string, endDate: string, status?: string) =>
      api.get<{ bookings: Array<{ id: number; booking_date: string; status: string; customer_name: string; customer_phone: string; total_rent: number; product_count: number }>; count: number }>(
        '/bookings/by-date-range/preview', { params: { start_date: startDate, end_date: endDate, ...(status ? { status } : {}) } }
      ),
    deleteByDateRange: (startDate: string, endDate: string, status?: string) =>
      api.delete<{ message: string; deleted_count: number }>(
        '/bookings/by-date-range', { params: { start_date: startDate, end_date: endDate, ...(status ? { status } : {}) } }
      ),
    deleteByIds: (ids: number[]) =>
      api.post<{ message: string; deleted_count: number }>(
        '/bookings/by-ids/delete', { ids }
      ),

    // Delayed bookings (products picked up but not returned past return date)
    getDelayed: () => api.get<Array<{
      booking_id: number;
      delayed_products: Array<{
        name: string;
        code: string;
        booked_to: string;
        days_delayed: number;
      }>;
    }>>('/bookings/delayed'),
    
    // Booking lifecycle
    confirm: (id: number, data: { confirmed_by: string }) => 
      api.put(`/bookings/${id}/confirm`, data),
    
    updateStatus: (id: number) => 
      api.put(`/bookings/${id}/status`),
    
    // Finalization
    finalize: (id: number, data: { 
      final_discount?: number; 
      finalized_by: string;
    }) => api.post(`/bookings/${id}/finalize`, data),
    
    // Activity log
    getActivityLog: (id: number) => 
      api.get<BookingActivityLog[]>(`/bookings/${id}/activity-log`),
    
    // Payment summary (uses payment-transactions service)
    getPaymentSummary: (id: number) => 
      api.get<PaymentSummary>(`/payment-transactions/summary/${id}`),
    
    // Get bookings for a product (for calendar/availability display)
    getByProductId: (productId: number, size?: string) => 
      api.get<Booking[]>(`/bookings/by-product/${productId}`, { params: size ? { size } : undefined }),
    
    // Preview booking calculation (no data persistence)
    getPreview: (data: {
      products: Array<{
        id: number;
        size?: string;
        discountType?: 'percentage' | 'fixed' | null;
        discountValue?: number;
      }>;
      transport_charge?: number;
      booking_discount_type?: 'percentage' | 'amount' | null;
      booking_discount_value?: number;
    }) => api.post<{
      products: Array<{
        id: number;
        name: string;
        code: string;
        rent: number;
        effective_rent: number;
        discount_amount: number;
        discount_type: string | null;
        security_deposit: number;
      }>;
      subtotal: number;
      transport_charge: number;
      booking_discount_amount: number;
      total: number;
    }>('/booking-preview/preview', data),
  };
}


