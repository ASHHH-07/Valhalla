#pragma once
#include "device.h"

struct Client {
  int fd;
  uint32_t ip, serial, seen, opened, window;
  unsigned frames;
};
bool transmit(Client &client, const char *data, size_t size);
void disconnect(Client &client);
bool startChat();
void handleFrame(Client &client, char *data, size_t length);
void departed(Client &client);
void maintainChat();
