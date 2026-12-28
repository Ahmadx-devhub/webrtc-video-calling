const { Server } = require("socket.io");

const io = new Server(Number(process.env.PORT || 8000), {
  cors: { origin: process.env.CLIENT_ORIGIN || ["http://localhost:3000", "http://localhost:3002"] },
});

io.on("connection", socket => {
  socket.on("room:join", data => {
    const email = typeof data?.email === "string" ? data.email.trim() : "";
    const room = typeof data?.room === "string" ? data.room.trim() : "";
    if (!email || email.length > 254 || !room || room.length > 100) {
      socket.emit("room:error", "Enter your email and a room name.");
      return;
    }
    const channel = "room:" + room;
    if (socket.data.channel && socket.data.channel !== channel) {
      socket.to(socket.data.channel).emit("user:left", { id: socket.id });
      socket.leave(socket.data.channel);
    }
    const users = [];
    for (const id of io.sockets.adapter.rooms.get(channel) || []) {
      const peer = io.sockets.sockets.get(id);
      if (peer && id !== socket.id) users.push({ id, email: peer.data.email });
    }
    socket.data.channel = channel;
    socket.data.email = email;
    socket.join(channel);
    socket.to(channel).emit("user:joined", { email, id: socket.id });
    socket.emit("room:join", { email, room, users });
  });

  function relay(event, targetEvent, field) {
    socket.on(event, data => {
      const peer = io.sockets.sockets.get(data?.to);
      if (!peer || peer === socket || !socket.data.channel ||
          peer.data.channel !== socket.data.channel || !data[field]) return;
      peer.emit(targetEvent, { from: socket.id, [field]: data[field] });
    });
  }
  relay("user:call", "incoming:call", "offer");
  relay("call:accepted", "call:accepted", "ans");
  relay("peer:ice-candidate", "peer:ice-candidate", "candidate");
  relay("peer:nego:needed", "peer:nego:needed", "offer");
  relay("peer:nego:done", "peer:nego:final", "ans");

  socket.on("room:leave", () => {
    if (!socket.data.channel) return;
    socket.to(socket.data.channel).emit("user:left", { id: socket.id });
    socket.leave(socket.data.channel);
    socket.data.channel = null;
    socket.data.email = null;
  });

  socket.on("disconnecting", () => {
    if (socket.data.channel) socket.to(socket.data.channel).emit("user:left", { id: socket.id });
  });
});
