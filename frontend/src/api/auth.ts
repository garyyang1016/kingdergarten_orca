import { requestData, refreshSessionSingleFlight, setAccessToken } from './client';
import type {
  AuthTokenResponse,
  InvitationVerifyResponse,
  UserSummary,
  WsTicketResponse,
} from '../types/entities';

export const authApi = {
  async login(email: string, password: string): Promise<AuthTokenResponse> {
    const data = await requestData<AuthTokenResponse>('/auth/login', {
      method: 'POST',
      auth: false,
      skipRefresh: true,
      body: { email, password },
    });
    setAccessToken(data.access_token);
    return data;
  },

  refresh: refreshSessionSingleFlight,

  async logout(): Promise<void> {
    try {
      await requestData<void>('/auth/logout', {
        method: 'POST',
        skipRefresh: true,
      });
    } finally {
      setAccessToken(null);
    }
  },

  me(signal?: AbortSignal): Promise<UserSummary> {
    return requestData<UserSummary>('/auth/me', { signal });
  },

  createWsTicket(): Promise<WsTicketResponse> {
    return requestData<WsTicketResponse>('/auth/ws-ticket', {
      method: 'POST',
    });
  },

  verifyInvitation(token: string): Promise<InvitationVerifyResponse> {
    return requestData<InvitationVerifyResponse>('/auth/invitations/verify', {
      method: 'POST',
      auth: false,
      skipRefresh: true,
      body: { token },
    });
  },

  async acceptInvitation(token: string, password: string): Promise<AuthTokenResponse> {
    const data = await requestData<AuthTokenResponse>('/auth/invitations/accept', {
      method: 'POST',
      auth: false,
      skipRefresh: true,
      body: { token, password },
    });
    setAccessToken(data.access_token);
    return data;
  },
};
