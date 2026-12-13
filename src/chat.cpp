#include "chat.h"
#include <ArduinoJson.h>
#include <LittleFS.h>
#include <WiFi.h>
#include <mbedtls/platform_util.h>

// All chat state belongs to the HTTP server task. The password worker receives
// only copies and returns its result through a one-element queue.
namespace {
constexpr unsigned historySize=32, roomCount=5;
struct Member {
  uint32_t id, expires, away, seq, window, sent, lastTyping, lastInvite;
  ChatConnection *socket;
  char token[49], user[17], name[25], status[49];
  int color;
  bool admin;
};
struct Room {
  uint32_t id, owner, ttl, members[capacity];
  int limit;
  char name[25], desc[81], code[33];
  bool has(uint32_t id) const {
    if (!id) return false;
    if (this->id==1) return true;
    for (auto m:members) if (m==id) return true;
    return false;
  }
  int count() const {
    int n=0;
    for (auto m:members) if (m) n++;
    return n;
  }
};
struct Message {
  uint32_t id, from, to, room, at, ttl, reply;
  int color;
  char name[25], text[385];
};
Member users[capacity];
Room rooms[roomCount];
Message logbook[historySize];
uint32_t nextUser=1, nextRoom=2, nextMsg=1, restartAt;
bool changed;
StaticJsonDocument<4096> out;
char buffer[4864];

Member *member(uint32_t id) {
  if (id) for (auto &u:users) if (u.id==id) return &u;
  return nullptr;
}
Member *attached(ChatConnection &c) {
  for (auto &u:users) if (u.socket==&c) return &u;
  return nullptr;
}
Room *roomById(uint32_t id) {
  if (id) for (auto &r:rooms) if (r.id==id) return &r;
  return nullptr;
}
bool visible(const Message &m, const Member &u) {
  if (!m.id || !u.id || (m.ttl && secondsUp()-m.at>=m.ttl)) return false;
  if (m.to) return u.id==m.from || u.id==m.to;
  auto r=roomById(m.room);
  return r && r->has(u.id);
}
void event(const char *type) {
  out.clear();
  out["t"]=type;
}
void emitTo(ChatConnection &c) {
  if (!c.serial) return;
  size_t n=serializeJson(out,buffer,sizeof buffer);
  if (out.overflowed() || n>=sizeof buffer || !transmit(c,buffer,n)) disconnect(c);
}
void broadcast() {
  for (auto &u:users) if (u.socket) emitTo(*u.socket);
}
void note(ChatConnection &c,const char *message,const char *type="error") {
  event(type);
  out["message"]=message;
  emitTo(c);
}
void presence(const Member &u, bool joined) {
  event("presence");
  out["user"]=u.user;
  out["joined"]=joined;
  broadcast();
  changed=true;
}
void state(Member &self) {
  event("state");
  out["me"]=self.id;
  out["admin"]=self.admin;
  out["up"]=secondsUp();
  out["seq"]=self.seq;
  auto list=out.createNestedArray("users");
  for (const auto &u:users) if (u.id) {
    auto obj=list.createNestedObject();
    obj["id"]=u.id;
    obj["user"]=u.user;
    obj["name"]=u.name;
    obj["color"]=u.color;
    obj["status"]=u.status;
    obj["online"]=u.socket!=nullptr;
  }
  auto allowed=out.createNestedArray("rooms");
  for (const auto &r:rooms) if (r.id && r.has(self.id)) {
    auto obj=allowed.createNestedObject();
    obj["id"]=r.id;
    obj["name"]=r.name;
    obj["desc"]=r.desc;
    obj["limit"]=r.limit;
    obj["count"]=r.id==1 ? list.size() : r.count();
    obj["owner"]=r.owner;
    obj["ttl"]=r.ttl;
  }
  emitTo(*self.socket);
}
void pack(const Message &m,bool historical) {
  event("msg");
  out["id"]=m.id;
  out["from"]=m.from;
  out["name"]=m.name;
  out["color"]=m.color;
  out["room"]=m.room;
  out["to"]=m.to;
  out["text"]=m.text;
  out["at"]=m.at;
  out["ttl"]=m.ttl;
  out["reply"]=m.reply;
  out["past"]=historical;
}
void history(Member &u,uint32_t room=0) {
  for (unsigned i=0;i<historySize;i++) {
    auto &m=logbook[(nextMsg+i)%historySize];
    if ((!room || m.room==room) && visible(m,u)) {
      pack(m,true);
      emitTo(*u.socket);
    }
  }
}
void removeRoom(Room &r) {
  for (auto &m:logbook) if (m.room==r.id) m={};
  r={};
  changed=true;
}
void drop(Member &u) {
  if (u.socket) {
    note(*u.socket,"Session ended. Sign in again.","ended");
    u.socket=nullptr;
    presence(u,false);
  }
  for (auto &r:rooms) if (r.id>1) {
    if (r.owner==u.id) removeRoom(r);
    else for (auto &id:r.members) if (id==u.id) id=0;
  }
  for (auto &m:logbook) if (m.to && (m.from==u.id || m.to==u.id)) m={};
  u={};
  changed=true;
}
void welcome(Member &u, ChatConnection &c) {
  if (u.socket && u.socket!=&c) {
    note(*u.socket,"Session moved to another connection.","ended");
    u.socket=nullptr;
  }
  randomHex(u.token,24);
  u.socket=&c;
  event("welcome");
  out["token"]=u.token;
  emitTo(c);
  state(u);
  history(u);
  presence(u,true);
}
bool valid(const char *s,size_t max,bool optional=false) {
  if (!s || strlen(s)>max) return false;
  bool content=false;
  for (;*s;s++) {
    if ((unsigned char)*s<32 && *s!='\n') return false;
    if (*s!=' ' && *s!='\n') content=true;
  }
  return content || optional;
}
bool username(const char *s) {
  if (!s || strlen(s)<2 || strlen(s)>16) return false;
  for (;*s;++s) if (!isalnum((unsigned char)*s) && *s!='_') return false;
  return true;
}
bool sameUser(const char *a,const char *b) {
  while (*a && tolower(*a)==tolower(*b)) { ++a; ++b; }
  return *a==*b;
}
bool duration(int t) {
  return t==0 || t==30 || t==60 || t==300 || t==1800 || t==3600;
}

enum Task { Login, Wifi, Invite, Admin };
struct Work {
  Config next;
  uint32_t serial,actor;
  Task task;
  char password[64], user[17];
  bool ok, admin;
};
Work job;
QueueHandle_t pending,done;
bool busy;
void worker(void *) {
  uint8_t flag=1;
  for (;;) {
    xQueueReceive(pending,&flag,portMAX_DELAY);
    auto &cfg=job.next;
    bool guest=cfg.invite.matches(job.password);
    job.admin=cfg.admin.matches(job.password);
    if (job.task==Login) job.ok=guest || job.admin;
    else {
      job.ok=!guest && !job.admin && strcmp(cfg.wifi,job.password);
      if (job.ok) {
        if (job.task==Wifi) strcpy(cfg.wifi,job.password);
        else (job.task==Invite?cfg.invite:cfg.admin).set(job.password);
      }
    }
    mbedtls_platform_zeroize(job.password,sizeof job.password);
    xQueueSend(done,&flag,portMAX_DELAY);
  }
}
struct Attempt {uint32_t ip, start, count;};
Attempt attempts[10];
bool allow(uint32_t ip) {
  uint32_t now=secondsUp();
  Attempt *freeSlot=nullptr;
  for (auto &a:attempts) {
    if (now-a.start>=60 || !a.ip) freeSlot=&a;
    else if (a.ip==ip) return ++a.count<=5;
  }
  if (!freeSlot) return false;
  *freeSlot={ip,now,1};
  return true;
}
ChatConnection *waiting;
void schedule(ChatConnection &c,Task task,const char *code,const char *user,uint32_t actor=0) {
  if (busy) return note(c,"Verifying another request. Try again shortly.");
  if (!strong(code)) return note(c,"Use 16–63 printable ASCII characters without spaces.");
  job={};
  job.task=task;
  job.next=config;
  job.serial=c.serial;
  job.actor=actor;
  strcpy(job.password,code);
  strcpy(job.user,user);
  waiting=&c;
  busy=true;
  uint8_t flag=1;
  xQueueSend(pending,&flag,0);
}
void complete(ChatConnection &c) {
  if (job.task!=Login) {
    auto actor=attached(c);
    if (!actor || !actor->admin || actor->id!=job.actor) return;
    if (!job.ok || !saveConfig(job.next)) return note(c,"Save failed. Use a different secret for each purpose.");
    note(c,"Saved. Device restarting.","ok");
    restartAt=secondsUp()+1;
    return;
  }
  if (attached(c)) return;
  if (!job.ok) return note(c,"That invitation code did not work.");
  Member *slot=nullptr;
  for (auto &u:users) {
    if (u.id && sameUser(u.user,job.user)) return note(c,"Username in use. Choose another.");
    if (!u.id) slot=&u;
  }
  if (!slot) return note(c,"Network full. Try again later.");
  slot->id=nextUser++;
  slot->expires=secondsUp()+7200;
  slot->admin=job.admin;
  slot->color=slot->id%4;
  strcpy(slot->user,job.user);
  strcpy(slot->name,job.user);
  welcome(*slot,c);
}
void authenticate(ChatConnection &c,JsonObject d,const char *op) {
  if (busy && waiting==&c) return note(c,"Please wait for verification.");
  if (!strcmp(op,"resume")) {
    const char *token=d["token"];
    if (token && strlen(token)==48)
      for (auto &u:users) if (u.id && equalBytes(token,u.token,48) &&
          secondsUp()<u.expires && (u.socket || secondsUp()-u.away<180)) return welcome(u,c);
    return note(c,"Session expired. Please sign in.","ended");
  }
  if (strcmp(op,"login")) return note(c,"Sign in first.");
  if (!allow(c.ip)) return note(c,"Too many attempts. Wait one minute.");
  if (!username(d["user"])) return note(c,"Use 2–16 letters, digits or underscores.");
  schedule(c,Login,d["code"],d["user"]);
}

void deliver(Member &u,JsonObject d,bool typing) {
  auto &c=*u.socket;
  uint32_t room=d["room"] | 0U, to=d["to"] | 0U, now=secondsUp();
  auto target=member(to);
  auto r=roomById(room);
  if (to ? (room || !target || target==&u || !target->socket) : (!r || !r->has(u.id)))
    return note(c,"Conversation unavailable.");
  if (typing) {
    if (now==u.lastTyping) return;
    u.lastTyping=now;
    event("typing");
    out["room"]=room;
    out["from"]=u.id;
    for (auto &p:users) if (p.socket && p.id!=u.id && (to ? &p==target : r->has(p.id))) emitTo(*p.socket);
    return;
  }
  const char *body=d["text"];
  uint32_t seq=d["seq"] | 0U, reply=d["reply"] | 0U;
  if (!valid(body,384) || !seq || seq<=u.seq) return note(c,"Invalid, repeated or oversized message.");
  if (now-u.window>=10) { u.sent=0; u.window=now; }
  if (++u.sent>8) return note(c,"Slow down. Eight messages per ten seconds.");
  if (reply) {
    auto &parent=logbook[reply%historySize];
    if (parent.id!=reply || !visible(parent,u) || parent.room!=room ||
        (to && parent.to!=to && parent.from!=to)) return note(c,"Reply no longer available.");
  }
  u.seq=seq;
  uint32_t id=nextMsg++;
  auto &m=logbook[id%historySize];
  m={};
  m.id=id; m.from=u.id; m.to=to; m.room=room; m.at=now;
  m.ttl=r?r->ttl:0; m.reply=reply; m.color=u.color;
  strcpy(m.name,u.name);
  strcpy(m.text,body);
  pack(m,false);
  out["seq"]=seq;
  for (auto &p:users) if (p.socket && visible(m,p)) emitTo(*p.socket);
}

void invite(ChatConnection &c, Room &r) {
  randomHex(r.code,16);
  event("invite");
  out["room"]=r.id;
  out["code"]=(const char*)r.code;
  emitTo(c);
}
void roomCommand(Member &u,JsonObject d,const char *op) {
  auto &c=*u.socket;
  int ttl=d["ttl"] | -1;
  if (!strcmp(op,"create")) {
    int limit=d["limit"] | 0;
    if (!duration(ttl) || !valid(d["name"],24) || !valid(d["desc"],80,true) ||
        limit<2 || limit>capacity) return note(c,"Check the name, description, timer and capacity.");
    for (auto &r:rooms) if (!r.id) {
      r.id=nextRoom++; r.owner=u.id; r.members[0]=u.id; r.ttl=ttl; r.limit=limit;
      strcpy(r.name,d["name"].as<const char*>());
      strcpy(r.desc,d["desc"].as<const char*>());
      changed=true;
      state(u);
      return invite(c,r);
    }
    return note(c,"Room limit reached.");
  }
  if (!strcmp(op,"join")) {
    const char *code=d["code"];
    if (!allow(c.ip)) return note(c,"Too many attempts. Wait one minute.");
    if (code && strlen(code)==32) for (auto &r:rooms)
      if (r.id>1 && !r.has(u.id) && r.count()<r.limit && equalBytes(code,r.code,32)) {
        for (auto &id:r.members) if (!id) { id=u.id; break; }
        changed=true;
        state(u);
        event("joined"); out["room"]=r.id; emitTo(c);
        history(u,r.id);
        return;
      }
    return note(c,"Invalid invitation, already joined or room full.");
  }
  auto r=roomById(d["room"] | 0U);
  if (!r) return note(c,"Room unavailable.");
  if (!strcmp(op,"leave") && r->id>1 && r->has(u.id) && r->owner!=u.id) {
    for (auto &id:r->members) if (id==u.id) id=0;
    changed=true;
  } else if (u.admin || r->owner==u.id) {
    if (!strcmp(op,"rotate") && r->id>1) return invite(c,*r);
    if (!strcmp(op,"delete") && r->id>1) removeRoom(*r);
    else if (!strcmp(op,"timer") && duration(ttl)) { r->ttl=ttl; changed=true; }
    else return note(c,"Invalid room operation.");
  } else return note(c,"Room permission required.");
  note(c,"Room updated.","ok");
}
void manage(Member &u,JsonObject d,const char *op) {
  auto &c=*u.socket;
  if (!u.admin) return note(c,"Administrator access required.");
  if (!strcmp(op,"stats")) {
    event("stats");
    out["heap"]=ESP.getFreeHeap();
    out["minimum"]=ESP.getMinFreeHeap();
    out["up"]=secondsUp();
    out["used"]=LittleFS.usedBytes();
    out["total"]=LittleFS.totalBytes();
    out["stations"]=WiFi.softAPgetStationNum();
    out["version"]=version;
    auto list=out.createNestedArray("rooms");
    for (const auto &r:rooms) if (r.id) {
      auto o=list.createNestedObject();
      o["id"]=r.id; o["name"]=r.name; o["ttl"]=r.ttl;
    }
    return emitTo(c);
  }
  if (!strcmp(op,"kick")) {
    auto target=member(d["id"] | 0U);
    if (!target || target==&u) return note(c,"Select another session.");
    drop(*target);
  } else if (!strcmp(op,"clear")) {
    for (auto &m:logbook) m={};
    event("clear");
    broadcast();
  } else if (!strcmp(op,"restart") && d["confirm"]==true) restartAt=secondsUp()+1;
  else if (!strcmp(op,"password")) {
    if (d["kind"]=="wifi") return schedule(c,Wifi,d["code"],"",u.id);
    if (d["kind"]=="admin") return schedule(c,Admin,d["code"],"",u.id);
    if (d["kind"]=="invite") return schedule(c,Invite,d["code"],"",u.id);
    return note(c,"Invalid secret type.");
  } else return note(c,"Invalid operation.");
  note(c,"Request completed.","ok");
}
} // namespace

bool startChat() {
  rooms[0].id=1;
  rooms[0].limit=capacity;
  strcpy(rooms[0].name,"General");
  strcpy(rooms[0].desc,"Everyone on Valhalla");
  pending=xQueueCreate(1,1);
  done=xQueueCreate(1,1);
  return pending && done && xTaskCreate(worker,"credentials",5120,nullptr,1,nullptr)==pdPASS;
}

void handleFrame(ChatConnection &c,char *data,size_t length) {
  uint32_t now=secondsUp();
  c.seen=now;
  if (now!=c.window) { c.window=now; c.frames=0; }
  if (++c.frames>12) return disconnect(c);
  StaticJsonDocument<768> doc;
  if (length>1024 || memchr(data,0,length) || strstr(data,"\\u0000") ||
      deserializeJson(doc,data,length,DeserializationOption::NestingLimit(2)) || !doc.is<JsonObject>())
    return note(c,"Invalid request.");
  JsonObject d=doc.as<JsonObject>();
  const char *op=d["t"] | "";
  if (!strcmp(op,"ping")) { event("pong"); out["up"]=now; return emitTo(c); }
  Member *u=attached(c);
  if (!u) return authenticate(c,d,op);
  if (now>=u->expires) return drop(*u);
  if (!strcmp(op,"logout")) return drop(*u);
  if (!strcmp(op,"msg") || !strcmp(op,"typing")) return deliver(*u,d,*op=='t');
  if (!strcmp(op,"profile")) {
    int color=d["color"] | -1;
    if (color<0 || color>3 || !valid(d["name"],24) || !valid(d["status"],48,true))
      return note(c,"Check display name (24 bytes) and status (48 bytes).");
    u->color=color;
    strcpy(u->name,d["name"].as<const char*>());
    strcpy(u->status,d["status"].as<const char*>());
    changed=true;
    return note(c,"Profile updated.","ok");
  }
  for (auto name:{"create","join","leave","rotate","delete","timer"})
    if (!strcmp(op,name)) return roomCommand(*u,d,op);
  manage(*u,d,op);
}

void departed(ChatConnection &c) {
  if (waiting==&c) waiting=nullptr;
  if (auto u=attached(c)) {
    u->socket=nullptr;
    u->away=secondsUp();
    presence(*u,false);
  }
}

void maintainChat() {
  uint32_t now=secondsUp();
  if (restartAt && now>=restartAt) ESP.restart();
  for (auto &u:users) if (u.id && (now>=u.expires || (!u.socket && now-u.away>=180))) drop(u);
  for (auto &m:logbook) if (m.id && m.ttl && now-m.at>=m.ttl) m={};
  uint8_t flag;
  if (busy && xQueueReceive(done,&flag,0)==pdTRUE) {
    busy=false;
    if (waiting && waiting->serial==job.serial) complete(*waiting);
    waiting=nullptr;
    mbedtls_platform_zeroize(&job,sizeof job);
  }
  if (changed) {
    changed=false;
    for (auto &u:users) if (u.socket) state(u);
  }
}
