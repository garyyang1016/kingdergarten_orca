import { requestData } from './client';
import { buildQueryString } from '../utils/format';
import type { Classroom, Facility, FacilityZone, PhilosophySection, Teacher } from '../types/entities';

export const publicApi = {
  getPhilosophy(signal?: AbortSignal): Promise<PhilosophySection[]> {
    return requestData<PhilosophySection[]>('/public/philosophy', { auth: false, signal });
  },

  getClassrooms(signal?: AbortSignal): Promise<Classroom[]> {
    return requestData<Classroom[]>('/public/classrooms', { auth: false, signal });
  },

  getTeachers(classroomId?: string, signal?: AbortSignal): Promise<Teacher[]> {
    const qs = buildQueryString({ classroom_id: classroomId });
    return requestData<Teacher[]>(`/public/teachers${qs}`, { auth: false, signal });
  },

  getTeacher(id: string, signal?: AbortSignal): Promise<Teacher> {
    return requestData<Teacher>(`/public/teachers/${encodeURIComponent(id)}`, { auth: false, signal });
  },

  getFacilities(zone?: FacilityZone, signal?: AbortSignal): Promise<Facility[]> {
    const qs = buildQueryString({ zone });
    return requestData<Facility[]>(`/public/facilities${qs}`, { auth: false, signal });
  },
};
