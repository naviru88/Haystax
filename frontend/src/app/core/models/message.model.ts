export interface DirectMessage {
  id: string;
  type: 'MESSAGE' | 'NOTIFICATION';
  conversationId: string;
  senderId: string;
  recipientId: string;
  content: string;
  isRead: boolean;
  createdAt: string;
}

export interface SendMessagePayload {
  conversationId: string;
  content: string;
}

export interface ConversationSummary {
  id: string;
  listingId?: string | null;
  listingTitle?: string | null;
  otherParticipantId: string;
  otherParticipantName: string;
  otherParticipantRole: string;
  lastMessage?: string | null;
  lastMessageAt?: string | null;
  status: string;
}

export interface MessagingContact {
  id: string;
  displayName: string;
  role: string;
}
