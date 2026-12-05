import { AxiosInstance } from 'axios';

export interface CustomerMeasurementProfile {
  id: number;
  measurementTemplateId: number | null;
  measurements: Record<string, string>;
  sourceBookingId: number | null;
  sourceProductCode: string | null;
  sourceProductImage: string | null;
  sourceProductName: string | null;
  sourceSize: string | null;
  createdAt: string;
}

export interface CustomerMeasurementProfilesResponse {
  profiles: Record<string, CustomerMeasurementProfile[]>;
}

export function createCustomerMeasurementProfilesApi(api: AxiosInstance) {
  return {
    /** Get past measurement profiles for a customer, grouped by product subcategory */
    getByUserId: (userId: number) =>
      api.get<CustomerMeasurementProfilesResponse>(`/customer-measurement-profiles/${userId}`),
  };
}
