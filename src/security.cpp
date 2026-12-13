#include "device.h"
#include <mbedtls/pkcs5.h>
#include <mbedtls/platform_util.h>
#include <Preferences.h>
#include <ArduinoJson.h>

Config config;

bool equalBytes(const void *a, const void *b, size_t length) {
  volatile uint8_t diff = 0;
  for (size_t i=0; i<length; ++i)
    diff |= ((const uint8_t*)a)[i] ^ ((const uint8_t*)b)[i];
  return diff == 0;
}

void randomHex(char *out, size_t n) {
  const char digits[] = "0123456789abcdef";
  while (n--) {
    uint8_t b = esp_random();
    *out++ = digits[b >> 4];
    *out++ = digits[b & 15];
  }
  *out = 0;
}

static bool derive(const char *s, const uint8_t *salt, uint8_t *out) {
  mbedtls_md_context_t ctx;
  mbedtls_md_init(&ctx);
  bool ok = !mbedtls_md_setup(&ctx, mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), 1)
    && !mbedtls_pkcs5_pbkdf2_hmac(&ctx, (const uint8_t*)s, strlen(s), salt, 16, 12000, 32, out);
  mbedtls_md_free(&ctx);
  return ok;
}

void Secret::set(const char *s) {
  esp_fill_random(salt,sizeof salt);
  if (!derive(s,salt,hash)) abort();
}

bool Secret::matches(const char *s) const {
  uint8_t check[32];
  bool ok = derive(s,salt,check) && equalBytes(check,hash,sizeof check);
  mbedtls_platform_zeroize(check,sizeof check);
  return ok;
}

bool saveConfig(const Config &next) {
  Preferences prefs;
  if (!prefs.begin("valhalla",false)) return false;
  // Commit both verifiers before retiring the old Wi-Fi passphrase record.
  bool ok = prefs.putBytes("config2",&next,sizeof next)==sizeof next;
  if (ok && prefs.isKey("config1")) prefs.remove("config1");
  prefs.end();
  if (ok) config = next;
  return ok;
}

void loadConfig() {
  Preferences prefs;
  if (prefs.begin("valhalla",true) &&
      prefs.getBytes("config2",&config,sizeof config)==sizeof config) return;
  prefs.end();
  Serial.setTimeout(3000);
  for (;;) {
    Serial.println("Valhalla needs USB setup");
    for (int i=0; i<100 && !Serial.available(); ++i) delay(10);
    if (!Serial.available()) continue;
    char line[512] = {};
    size_t n = Serial.readBytesUntil('\n',line,sizeof(line)-1);
    StaticJsonDocument<384> d;
    if (deserializeJson(d,line,n)) continue;
    const char *a=d["admin"], *g=d["invite"];
    if (!validCode(a,true)||!validCode(g,false)||!strcmp(a,g)) continue;
    Config fresh{};
    fresh.admin.set(a);
    fresh.invite.set(g);
    mbedtls_platform_zeroize(line,sizeof line);
    if (saveConfig(fresh)) {
      Serial.println("Valhalla configured");
      return;
    }
  }
}
