#pragma once
#include <Arduino.h>
#include <esp_http_server.h>
#include <esp_timer.h>

constexpr char address[] = "192.168.4.1";
constexpr char networkName[] = "Valhalla";
constexpr char version[] = "1.0.0";
#ifdef VALHALLA_TLS
constexpr char origin[] = "https://192.168.4.1";
constexpr int capacity = 2;
#else
constexpr char origin[] = "http://192.168.4.1";
constexpr int capacity = 6;
#endif
inline uint32_t secondsUp() { return esp_timer_get_time() / 1000000ULL; }

struct Secret {
  uint8_t salt[16], hash[32];
  void set(const char *password);
  bool matches(const char *password) const;
};
struct Config {
  char wifi[64];
  Secret invite, admin;
};
extern Config config;
void loadConfig();
bool saveConfig(const Config &next);
bool strong(const char *s);
bool equalBytes(const void *a, const void *b, size_t length);
void randomHex(char *result, size_t bytes);

bool startWeb();
void serviceWeb();
