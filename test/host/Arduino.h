#pragma once
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <cctype>
#include <cassert>
#include <initializer_list>
static uint32_t clockSeconds=50;
int64_t esp_timer_get_time(){return clockSeconds*1000000LL;}
void mbedtls_platform_zeroize(void *p,size_t n){memset(p,0,n);}
struct Board {
  int getFreeHeap(){return 90000;}
  int getMinFreeHeap(){return 70000;}
  int usedBytes(){return 20000;}
  int totalBytes(){return 1048576;}
  int softAPgetStationNum(){return 3;}
  void restart(){assert(false);}
} ESP,WiFi,LittleFS;
using QueueHandle_t=int;
int xQueueCreate(int,int){return 1;}
constexpr int portMAX_DELAY=1, pdPASS=1,pdTRUE=1;
bool finished;
int xQueueReceive(int,void*,int){bool was=finished;finished=false;return was;}
int xQueueSend(int,void*,int){return 1;}
int xTaskCreate(void(*)(void*),const char*,int,void*,int,void*){return 1;}
