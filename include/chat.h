#pragma once
#include "device.h"

struct ChatConnection {
  int fd;
  uint32_t ip, serial, seen, opened, window;
  unsigned frames;
};
bool transmit(ChatConnection &client, const char *data, size_t size);
void disconnect(ChatConnection &client);
bool startChat();
void handleFrame(ChatConnection &client, char *data, size_t length);
void departed(ChatConnection &client);
void maintainChat();
