import { useEffect, useRef, useState } from "react";

type Signal = {
  type: string;
  from: string;
  data?: RTCSessionDescriptionInit | RTCIceCandidateInit;
};

export default function CallTest() {
  const id = new URLSearchParams(location.search).get("user") ?? "user1";
  const other = id === "user1" ? "user2" : "user1";
  const socket = useRef<WebSocket | null>(null);
  const peer = useRef<RTCPeerConnection | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const pendingOffer = useRef<RTCSessionDescriptionInit | null>(null);
  const candidates = useRef<RTCIceCandidateInit[]>([]);
  const [status, setStatus] = useState("Connecting");
  const [incoming, setIncoming] = useState(false);

  function send(type: string, data?: unknown) {
    if (socket.current?.readyState === WebSocket.OPEN) {
      socket.current.send(JSON.stringify({ to: other, type, data }));
    }
  }

  function cleanup() {
    peer.current?.close();
    peer.current = null;
    mic.current?.getTracks().forEach(t => t.stop());
    mic.current = null;
    candidates.current = [];
    pendingOffer.current = null;
    if (audio.current) audio.current.srcObject = null;
    setIncoming(false);
  }

  async function createPeer() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    mic.current = stream;
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });
    peer.current = pc;
    stream.getTracks().forEach(track => pc.addTrack(track, stream));
    pc.onicecandidate = e => {
      if (e.candidate) send("ice", e.candidate.toJSON());
    };
    pc.ontrack = e => {
      if (audio.current) {
        audio.current.srcObject = new MediaStream([e.track]);
        void audio.current.play().catch(() => setStatus("Press play on audio"));
      }
    };
    pc.onconnectionstatechange = () => setStatus(pc.connectionState);
    return pc;
  }

  async function flushIce(pc: RTCPeerConnection) {
    for (const c of candidates.current.splice(0)) await pc.addIceCandidate(c);
  }

  useEffect(() => {
    const ws = new WebSocket(`ws://127.0.0.1:8000/ws/call/${id}`);
    socket.current = ws;
    ws.onopen = () => setStatus("Online");
    ws.onclose = () => setStatus("Offline");
    ws.onmessage = async e => {
      const msg: Signal = JSON.parse(e.data);
      try {
        if (msg.type === "unavailable") {
          cleanup();
          setStatus("Other user offline");
        } else if (msg.type === "offer") {
          pendingOffer.current = msg.data as RTCSessionDescriptionInit;
          setIncoming(true);
          setStatus("Incoming call");
        } else if (msg.type === "answer" && peer.current) {
          await peer.current.setRemoteDescription(msg.data as RTCSessionDescriptionInit);
          await flushIce(peer.current);
        } else if (msg.type === "ice") {
          const c = msg.data as RTCIceCandidateInit;
          if (peer.current?.remoteDescription) await peer.current.addIceCandidate(c);
          else candidates.current.push(c);
        } else if (msg.type === "end") {
          cleanup();
          setStatus("Call ended");
        }
      } catch (err) {
        console.error(err);
        setStatus("Signaling error");
      }
    };
    return () => { ws.close(); cleanup(); };
  }, [id]);

  async function call() {
    try {
      const pc = await createPeer();
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      send("offer", offer);
      setStatus("Calling");
    } catch (err) { cleanup(); setStatus(String(err)); }
  }

  async function accept() {
    try {
      if (!pendingOffer.current) return;
      const pc = await createPeer();
      await pc.setRemoteDescription(pendingOffer.current);
      await flushIce(pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      send("answer", answer);
      setIncoming(false);
      setStatus("Connecting call");
    } catch (err) { cleanup(); setStatus(String(err)); }
  }

  return (
    <main>
      <h2>{id} — {status}</h2>
      {incoming ? (
        <button onClick={accept}>Accept</button>
      ) : (
        <button disabled={!!peer.current || status === "Offline" || status === "Connecting"}
          onClick={call}>Call {other}</button>
      )}
      <button onClick={() => { send("end"); cleanup(); setStatus("Call ended"); }}>
        Hang up
      </button>
      <audio ref={audio} autoPlay controls />
    </main>
  );
}