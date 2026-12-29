export interface DirectoryUser {
  id: string;
  name: string;
  mobile_number: string;
  preferred_language: string;
  is_online: boolean;
}

export interface IceServerConfig {
  urls: string[];
  username?: string | null;
  credential?: string | null;
}

export type CallPhase =
  | "idle"
  | "outgoing"
  | "incoming"
  | "connecting"
  | "active";

export interface CallPeer {
  id: string;
  name: string;
}

export interface ParticipantTranslationState {
  name: string;
  spoken_language: string;
  listening_language: string;
  tts_available: boolean;
}

export interface CallTranslationState {
  enabled: boolean;
  participants: Record<string, ParticipantTranslationState>;
}

export interface CaptionEntry {
  id: string;
  speakerId: string;
  speakerName: string;
  sourceLanguage: string;
  targetLanguage: string;
  sourceText: string;
  translatedText: string;
  ttsAvailable: boolean;
}

export interface ServerPresenceSnapshot {
  type: "presence.snapshot";
  online_user_ids: string[];
}

export interface ServerPresenceUpdate {
  type: "presence.update";
  user_id: string;
  is_online: boolean;
}

export interface ServerCallOutgoing {
  type: "call.outgoing";
  call_id: string;
  callee_id: string;
  callee_name: string;
  translation?: CallTranslationState;
}

export interface ServerCallIncoming {
  type: "call.incoming";
  call_id: string;
  caller_id: string;
  caller_name: string;
  translation?: CallTranslationState;
}

export interface ServerCallAccepted {
  type: "call.accepted";
  call_id: string;
  translation?: CallTranslationState;
}

export interface ServerCallTranslationState {
  type: "call.translation.state";
  call_id: string;
  translation: CallTranslationState;
}

export interface ServerCallRejected {
  type: "call.rejected";
  call_id: string;
}

export interface ServerCallCancelled {
  type: "call.cancelled";
  call_id: string;
}

export interface ServerCallTimeout {
  type: "call.timeout";
  call_id: string;
}

export interface ServerCallBusy {
  type: "call.busy";
  callee_id?: string;
  callee_name?: string;
  message: string;
}

export interface ServerCallUnavailable {
  type: "call.unavailable";
  callee_id?: string;
  callee_name?: string;
  message: string;
}

export interface ServerCallEnded {
  type: "call.ended";
  call_id: string;
  reason?: string;
}

export interface ServerWebRTCOffer {
  type: "webrtc.offer";
  call_id: string;
  from_user_id: string;
  data: RTCSessionDescriptionInit;
}

export interface ServerWebRTCAnswer {
  type: "webrtc.answer";
  call_id: string;
  from_user_id: string;
  data: RTCSessionDescriptionInit;
}

export interface ServerWebRTCIce {
  type: "webrtc.ice";
  call_id: string;
  from_user_id: string;
  data: RTCIceCandidateInit;
}

export interface ServerCallError {
  type: "error";
  message: string;
}

export type ServerSignalEvent =
  | ServerPresenceSnapshot
  | ServerPresenceUpdate
  | ServerCallOutgoing
  | ServerCallIncoming
  | ServerCallAccepted
  | ServerCallTranslationState
  | ServerCallRejected
  | ServerCallCancelled
  | ServerCallTimeout
  | ServerCallBusy
  | ServerCallUnavailable
  | ServerCallEnded
  | ServerWebRTCOffer
  | ServerWebRTCAnswer
  | ServerWebRTCIce
  | ServerCallError;

export type ClientSignalEvent =
  | { type: "call.invite"; callee_id: string; translation_enabled?: boolean }
  | { type: "call.accept"; call_id: string }
  | { type: "call.reject"; call_id: string }
  | { type: "call.cancel"; call_id: string }
  | { type: "call.end"; call_id: string }
  | {
      type: "call.translation.configure";
      call_id: string;
      enabled?: boolean;
      spoken_language?: string;
      listening_language?: string;
    }
  | { type: "webrtc.offer"; call_id: string; data: RTCSessionDescriptionInit }
  | { type: "webrtc.answer"; call_id: string; data: RTCSessionDescriptionInit }
  | { type: "webrtc.ice"; call_id: string; data: RTCIceCandidateInit };

export interface LatencyMetrics {
  stt_first_partial_ms?: number | null;
  stt_final_ms?: number | null;
  translate_ms?: number | null;
  tts_first_chunk_ms?: number | null;
  tts_total_ms?: number | null;
  pipeline_to_first_audio_ms?: number | null;
  tts_reused_connection?: boolean;
}

export type MediaServerEvent =
  | {
      type: "caption.partial";
      speaker_id: string;
      speaker_name: string;
      target_id: string;
      text: string;
    }
  | {
      type: "caption.final";
      utterance_id?: string;
      speaker_id: string;
      speaker_name: string;
      target_id: string;
      source_language: string;
      target_language: string;
      source_text: string;
      translated_text: string;
      tts_available: boolean;
      metrics?: LatencyMetrics;
    }
  | {
      type: "translation.error";
      speaker_id: string;
      message: string;
    }
  | {
      type: "audio.start";
      utterance_id?: string;
      codec: string;
      sample_rate: number;
      streaming?: boolean;
      size_bytes?: number;
    }
  | {
      type: "audio.end";
      utterance_id?: string;
      chunk_count?: number;
      size_bytes?: number;
      metrics?: LatencyMetrics;
    };
