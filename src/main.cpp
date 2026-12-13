#include "device.h"
#include <DNSServer.h>
#include <WiFi.h>
#include <LittleFS.h>

static DNSServer dns;

static void halt(const char *why) {
  Serial.println(why);
  WiFi.mode(WIFI_OFF);
  while (true) delay(1000);
}

void setup() {
  Serial.begin(115200);
  WiFi.persistent(false);
  // Enable RF entropy for provisioning before bringing up the protected AP.
  if (!WiFi.mode(WIFI_STA)) halt("Radio unavailable");
  loadConfig();
  if (!LittleFS.begin(false)) halt("Upload LittleFS, then reset");
  IPAddress ip(192,168,4,1);
  if (!WiFi.mode(WIFI_AP) || !WiFi.softAPConfig(ip,ip,IPAddress(255,255,255,0))
      || !WiFi.softAP(networkName,config.wifi,1,false,8)) halt("Access point unavailable");
  if (!dns.start(53,"*",ip) || !startWeb()) halt("Check filesystem and server configuration");
  Serial.println("Valhalla ready");
}

void loop() {
  dns.processNextRequest();
  serviceWeb();
  delay(2);
}
