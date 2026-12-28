import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSocket } from "../context/SocketProvider";
import { useLocation, useNavigate } from "react-router-dom";
import peer from "../service/peer";

const RoomPage = () => {
  const socket = useSocket();
  const { state } = useLocation();
  const [remoteSocketId, setRemoteSocketId] = useState(
    state?.users?.[0]?.id || null
  );
  const [myStream, setMyStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);

  const [mediaError, setMediaError] = useState("");
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const navigate = useNavigate();
  const media = useRef(null);
  const pendingMedia = useRef(null);

  useEffect(() => {
    let cancelled = false;
    const request = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
        if (cancelled) {
          stream.getTracks().forEach(track => track.stop());
          return null;
        }
        media.current = stream;
        setMyStream(stream);
        return stream;
      } catch {
        if (!cancelled) setMediaError("Allow camera and microphone access, then rejoin the room.");
        return null;
      }
    };
    const pending = request();
    pendingMedia.current = pending;
    return () => {
      cancelled = true;
      media.current?.getTracks().forEach(track => track.stop());
      media.current = null;
      pendingMedia.current = null;
      peer.peer.close();
      peer.createPeer();
    };
  }, []);

  function toggle(kind) {
    if (!myStream) return;
    const disabled = kind === "audio" ? muted : cameraOff;
    myStream.getTracks().filter(track => track.kind === kind)
      .forEach(track => { track.enabled = disabled; });
    if (kind === "audio") setMuted(!muted);
    else setCameraOff(!cameraOff);
  }

  const sendStreams = useCallback((stream = myStream) => {
    if (!stream) return;
    for (const track of stream.getTracks()) {
      const alreadySending = peer.peer
        .getSenders()
        .some((sender) => sender.track === track);

      if (!alreadySending) {
        peer.peer.addTrack(track, stream);
      }
    }
  }, [myStream]);


  useEffect(() => {
    peer.peer.ontrack = (event) => {
      console.log("Got Remote Stream");
      setRemoteStream(event.streams[0]);
    };
  }, []);


  useEffect(() => {
    peer.peer.onicecandidate = (event) => {
      if (event.candidate && remoteSocketId) {
        socket.emit("peer:ice-candidate", {
          to: remoteSocketId,
          candidate: event.candidate,
        });
      }
    };
  }, [remoteSocketId, socket]);

  const handleUserJoined = useCallback(({ id }) => {
    setRemoteSocketId(id);
  }, []);

  
  const handleCallUser = useCallback(async () => {
    if (!remoteSocketId || !myStream) return;

    console.log("Calling user...");
    sendStreams();

    const offer = await peer.getOffer();
    socket.emit("user:call", { to: remoteSocketId, offer });
  }, [remoteSocketId, myStream, socket, sendStreams]);


  const handleIncomingCall = useCallback(
    async ({ from, offer }) => {
      console.log("Incoming call");
      setRemoteSocketId(from);

      const stream = myStream || await pendingMedia.current;
      if (!stream || stream !== media.current) return;
      sendStreams(stream);

      const answer = await peer.getAnswer(offer);
      socket.emit("call:accepted", { to: from, ans: answer });
    },
    [myStream, socket, sendStreams]
  );

  const handleCallAccepted = useCallback(async ({ ans }) => {
    console.log("Call Accepted!");
    await peer.setRemoteDescription(ans);
  }, []);

  const handleIceCandidate = useCallback(async ({ candidate }) => {
    try {
      if (candidate) {
        await peer.peer.addIceCandidate(candidate);
      }
    } catch (err) {
      console.error("Error adding ICE candidate:", err);
    }
  }, []);


  useEffect(() => {
    function handleLeft({ id }) {
      if (id === remoteSocketId) {
        setRemoteSocketId(null);
        setRemoteStream(null);
      }
    }
    socket.on("user:left", handleLeft);
    socket.on("user:joined", handleUserJoined);
    socket.on("incoming:call", handleIncomingCall);
    socket.on("call:accepted", handleCallAccepted);
    socket.on("peer:ice-candidate", handleIceCandidate);

    return () => {
      socket.off("user:left", handleLeft);
      socket.off("user:joined", handleUserJoined);
      socket.off("incoming:call", handleIncomingCall);
      socket.off("call:accepted", handleCallAccepted);
      socket.off("peer:ice-candidate", handleIceCandidate);
    };
  }, [socket, remoteSocketId, handleUserJoined, handleIncomingCall, handleCallAccepted, handleIceCandidate]);

  return (
    <main className="room-page">
      <div className="room-shell">
        <header className="room-header">
          <div>
            <p className="eyebrow">Live room</p>
            <h1>Room Page</h1>
            <p className="room-subtitle">Your private conversation space.</p>
          </div>
          <p className={`connection-status${remoteSocketId ? "" : " offline"}`}>
            {remoteStream ? "Connected" : remoteSocketId ? "Ready to call" : "Waiting for someone"}
          </p>
        </header>

        {mediaError && <p role="alert">{mediaError}</p>}
        <div className="room-actions" style={{ flexWrap: "wrap", gap: "10px" }}>
          {remoteSocketId && <button className="call-button" disabled={!myStream} onClick={handleCallUser}>Start call</button>}
          <button className="call-button" disabled={!myStream} aria-pressed={muted} onClick={() => toggle("audio")}>
            {muted ? "Unmute" : "Mute"}
          </button>
          <button className="call-button" disabled={!myStream} aria-pressed={cameraOff} onClick={() => toggle("video")}>
            {cameraOff ? "Camera on" : "Camera off"}
          </button>
          <button className="call-button" onClick={() => navigate("/", { replace: true })}>Leave</button>
        </div>

        <div className="video-grid">
        {myStream && (
          <section className="video-card">
            <h3>My Stream</h3>
            <video
              playsInline
              muted
              autoPlay
              ref={(video) => {
                if (video) video.srcObject = myStream;
              }}
            />
          </section>
        )}

        {remoteStream && (
          <section className="video-card">
            <h3>Remote Stream</h3>
            <video
              playsInline
              autoPlay
              ref={(video) => {
                if (video) video.srcObject = remoteStream;
              }}
            />
          </section>
        )}
        </div>
      </div>
    </main>
  );
};

export default RoomPage;
