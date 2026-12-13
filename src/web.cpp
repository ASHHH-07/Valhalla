#include "chat.h"
#include <atomic>
#include <lwip/sockets.h>
#include <LittleFS.h>
#include <esp_https_server.h>

static httpd_handle_t server;
static ChatConnection clients[capacity+2];
static uint32_t connectionId;
static std::atomic<bool> queued{false};

bool transmit(ChatConnection &client, const char *data, size_t size) {
  httpd_ws_frame_t frame{};
  frame.type=HTTPD_WS_TYPE_TEXT;
  frame.payload=(uint8_t*)data;
  frame.len=size;
  return httpd_ws_send_frame_async(server,client.fd,&frame)==ESP_OK;
}

void disconnect(ChatConnection &client) {
  if (client.serial) {
    httpd_sess_trigger_close(server,client.fd);
    client.serial=0;
  }
}

static void release(void *context) {
  ChatConnection &c=*(ChatConnection*)context;
  departed(c);
  c={};
}

static esp_err_t redirect(httpd_req_t *r) {
  httpd_resp_set_status(r,"302 Found");
  httpd_resp_set_hdr(r,"Location",origin);
  httpd_resp_set_hdr(r,"Cache-Control","no-store");
  httpd_resp_set_hdr(r,"Connection","close");
  httpd_resp_sendstr(r,"Open Valhalla at 192.168.4.1 in a full browser.");
  return ESP_FAIL; // Release the probe socket immediately.
}

static bool headerIs(httpd_req_t *r, const char *key, const char *expected) {
  char value[64];
  return httpd_req_get_hdr_value_str(r,key,value,sizeof value)==ESP_OK &&
         !strcmp(expected,value);
}

static esp_err_t socketHandler(httpd_req_t *r) {
  if (r->method==HTTP_GET) {
    if (!headerIs(r,"Host",address) || !headerIs(r,"Origin",origin) || r->sess_ctx) return ESP_FAIL;
    for (auto &c:clients) if (!c.opened && !c.serial && !c.fd) {
      sockaddr_in peer{};
      socklen_t len=sizeof peer;
      int fd=httpd_req_to_sockfd(r);
      if (getpeername(fd,(sockaddr*)&peer,&len)!=0) return ESP_FAIL;
      c.fd=fd;
      c.ip=peer.sin_addr.s_addr;
      c.serial=++connectionId;
      c.seen=c.opened=secondsUp();
      r->sess_ctx=&c;
      r->free_ctx=release;
      return ESP_OK;
    }
    return ESP_FAIL;
  }
  auto c=(ChatConnection*)r->sess_ctx;
  if (!c || !c->serial) return ESP_FAIL;
  httpd_ws_frame_t frame{};
  uint8_t data[1025]={};
  frame.payload=data;
  if (httpd_ws_recv_frame(r,&frame,1024)!=ESP_OK || !frame.final ||
      frame.type!=HTTPD_WS_TYPE_TEXT || frame.len==0 || frame.len>1024) return ESP_FAIL;
  handleFrame(*c,(char*)data,frame.len);
  return ESP_OK;
}

static esp_err_t asset(httpd_req_t *r) {
  if (!headerIs(r,"Host",address)) return redirect(r);
  const char *path=r->uri;
  const char *mime;
  if (!strcmp(path,"/") || !strcmp(path,"/index.html")) {
    path="/index.html";
    mime="text/html; charset=utf-8";
  } else if (!strcmp(path,"/style.css")) mime="text/css";
  else if (!strcmp(path,"/app.js") || !strcmp(path,"/art.js")) mime="text/javascript";
  else if (!strcmp(path,"/favicon.ico")) {
    httpd_resp_set_status(r,"204 No Content");
    return httpd_resp_send(r,nullptr,0);
  } else return redirect(r);

  File f=LittleFS.open(path,"r");
  if (!f) return httpd_resp_send_err(r,HTTPD_404_NOT_FOUND,"Upload LittleFS");
  httpd_resp_set_type(r,mime);
  httpd_resp_set_hdr(r,"Cache-Control","no-store");
  httpd_resp_set_hdr(r,"X-Content-Type-Options","nosniff");
  httpd_resp_set_hdr(r,"Referrer-Policy","no-referrer");
  httpd_resp_set_hdr(r,"Content-Security-Policy",
    "default-src 'self'; connect-src 'self' ws://192.168.4.1 wss://192.168.4.1; "
    "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  char chunk[1024];
  while (size_t n=f.read((uint8_t*)chunk,sizeof chunk))
    if (httpd_resp_send_chunk(r,chunk,n)!=ESP_OK) return ESP_FAIL;
  return httpd_resp_send_chunk(r,nullptr,0);
}

static bool route(httpd_handle_t h, const char *path, esp_err_t (*handler)(httpd_req_t*), bool ws=false) {
  httpd_uri_t uri{};
  uri.uri=path;
  uri.method=HTTP_GET;
  uri.handler=handler;
  uri.is_websocket=ws;
  return httpd_register_uri_handler(h,&uri)==ESP_OK;
}

#ifdef VALHALLA_TLS
static size_t readPem(const char *path,uint8_t *dest,size_t maxSize) {
  File f=LittleFS.open(path);
  if (!f || !f.size() || f.size()>=maxSize) return 0;
  size_t n=f.read(dest,f.size());
  return n==f.size()? n+1 : 0;
}
#endif

bool startWeb() {
  httpd_config_t cfg=HTTPD_DEFAULT_CONFIG();
  cfg.stack_size=10240;
  cfg.max_open_sockets=9;
  cfg.lru_purge_enable=true;
  cfg.recv_wait_timeout=2;
  cfg.send_wait_timeout=1;
  cfg.uri_match_fn=httpd_uri_match_wildcard;
#ifdef VALHALLA_TLS
  httpd_handle_t portal;
  cfg.max_open_sockets=2;
  cfg.stack_size=4096;
  if (httpd_start(&portal,&cfg)!=ESP_OK || !route(portal,"/*",redirect)) return false;
  httpd_ssl_config_t tls=HTTPD_SSL_CONFIG_DEFAULT();
  cfg.ctrl_port++;
  cfg.max_open_sockets=3;
  cfg.stack_size=12288;
  tls.httpd=cfg;
  static uint8_t cert[4096],key[2048];
  tls.cacert_pem=cert;
  tls.cacert_len=readPem("/private/server.pem",cert,sizeof cert);
  tls.prvtkey_pem=key;
  tls.prvtkey_len=readPem("/private/server.key",key,sizeof key);
  if (!tls.cacert_len || !tls.prvtkey_len || httpd_ssl_start(&server,&tls)!=ESP_OK) return false;
#else
  if (httpd_start(&server,&cfg)!=ESP_OK) return false;
#endif
  return startChat() && route(server,"/ws",socketHandler,true) && route(server,"/*",asset);
}

static void maintain(void *) {
  for (auto &c:clients) if (c.serial && secondsUp()-c.seen>50) disconnect(c);
  maintainChat();
  queued=false;
}

void serviceWeb() {
  static uint32_t last;
  if (millis()-last<250) return;
  last=millis();
  if (!queued.exchange(true) && httpd_queue_work(server,maintain,nullptr)!=ESP_OK) queued=false;
}
