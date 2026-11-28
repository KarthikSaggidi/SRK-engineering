export interface WhatsAppStatus {
  configured: boolean;
  state: string;
  qrData?: string | null;
  pairingMethod?: 'CAMERA' | 'LINKED_DEVICE';
  account?: string | null;
}
export interface WhatsAppChat {
  id: string;
  name: string;
  unread: number;
  timestamp: number;
}
export interface WhatsAppMessage {
  id: string;
  body: string;
  fromMe: boolean;
  timestamp: number;
  hasMedia: boolean;
  type: string;
  ack: number;
}
export interface WhatsAppResult {
  status: 'SENT' | 'SENDING' | 'UNCERTAIN';
  chatId: string;
  messages: { id: string; name: string }[];
  total: number;
  updatedAt: string;
}
