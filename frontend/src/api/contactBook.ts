import { requestData } from './client';
import { buildQueryString } from '../utils/format';
import type {
  ContactBookEntry,
  ContactMessage,
  ContactMessagesResponse,
  StudentSummary,
  UpsertContactEntryRequest,
} from '../types/entities';

export const contactBookApi = {
  listStudents(signal?: AbortSignal): Promise<StudentSummary[]> {
    return requestData<StudentSummary[]>('/contact-book/students', { signal });
  },

  getEntry(studentId: string, date: string, signal?: AbortSignal): Promise<ContactBookEntry | null> {
    const qs = buildQueryString({ student_id: studentId, date });
    return requestData<ContactBookEntry | null>(`/contact-book/entries${qs}`, { signal });
  },

  upsertEntry(payload: UpsertContactEntryRequest): Promise<ContactBookEntry> {
    return requestData<ContactBookEntry>('/contact-book/entries', {
      method: 'PUT',
      body: payload,
    });
  },

  publishEntry(entryId: string): Promise<ContactBookEntry> {
    return requestData<ContactBookEntry>(`/contact-book/entries/${encodeURIComponent(entryId)}/publish`, {
      method: 'POST',
    });
  },

  ackEntry(entryId: string, ackNote?: string): Promise<ContactBookEntry> {
    return requestData<ContactBookEntry>(`/contact-book/entries/${encodeURIComponent(entryId)}/ack`, {
      method: 'POST',
      body: ackNote ? { ack_note: ackNote } : {},
    });
  },

  async listMessages(
    studentId: string,
    params?: { since_seq_id?: number; limit?: number },
    signal?: AbortSignal,
  ): Promise<ContactMessagesResponse> {
    const qs = buildQueryString({
      since_seq_id: params?.since_seq_id,
      limit: params?.limit ?? 50,
    });
    const res = await requestData<ContactMessagesResponse>(
      `/contact-book/threads/${encodeURIComponent(studentId)}/messages${qs}`,
      { signal },
    );
    return {
      thread_id: res?.thread_id ?? null,
      student_id: res?.student_id ?? studentId,
      last_seq_id: typeof res?.last_seq_id === 'number' ? res.last_seq_id : 0,
      messages: Array.isArray(res?.messages) ? res.messages : [],
    };
  },

  sendMessageRest(
    studentId: string,
    payload: { client_msg_id: string; body?: string; attachment_asset_id?: string | null },
  ): Promise<ContactMessage> {
    return requestData<ContactMessage>(
      `/contact-book/threads/${encodeURIComponent(studentId)}/messages`,
      {
        method: 'POST',
        body: payload,
      },
    );
  },

  markRead(studentId: string, upToSeqId: number): Promise<void> {
    return requestData<void>(
      `/contact-book/threads/${encodeURIComponent(studentId)}/read`,
      {
        method: 'POST',
        body: { up_to_seq_id: upToSeqId },
      },
    );
  },
};
