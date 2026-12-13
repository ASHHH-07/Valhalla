// Test the actual dispatcher, replacing the ESP32, password worker and network.
#include "../src/chat.cpp"
#include <string>
#include <iostream>
Config config;
bool Secret::matches(const char*)const{return false;}
void Secret::set(const char*){}
bool saveConfig(const Config&){return true;}
bool equalBytes(const void *a,const void *b,size_t n){return !memcmp(a,b,n);}
void randomHex(char *s,size_t n){static char b='a';memset(s,b++,n*2);s[n*2]=0;}

std::string sent[5];
bool transmit(ChatConnection &c,const char *p,size_t n){sent[c.fd].append(p,n).append("\n");return true;}
void disconnect(ChatConnection &c){c.serial=0;}
bool got(int fd,const char *s){return sent[fd].find(s)!=std::string::npos;}
void send(ChatConnection &c,std::string text){
  for(auto &s:sent)s.clear();
  ++clockSeconds;
  handleFrame(c,&text[0],text.size());
}
void login(ChatConnection &c,const char *name,bool admin=false) {
  send(c,std::string("{\"t\":\"login\",\"user\":\"")+name+"\",\"code\":\"abcdefghijklmnop\"}");
  assert(busy);
  job.ok=true;
  job.admin=admin;
  finished=true;
  maintainChat();
  assert(attached(c) && got(c.fd,"welcome"));
}
// Synchronous test transport for Playwright. No listening socket or real credentials.
int bridge() {
  ChatConnection clients[5]={};
  std::string line;
  while (std::getline(std::cin,line)) {
    int id=line.at(0)-'0';
    assert(id>0 && id<5);
    ChatConnection &c=clients[id];
    c.fd=c.ip=c.serial=id;
    send(c,line.substr(1));
    if (busy) {
      job.admin=!strcmp(job.password,"integration-admin");
      job.ok=job.admin || !strcmp(job.password,"483926");
      finished=true;
    }
    maintainChat();
    for(int i=1;i<5;i++) if(!sent[i].empty()){
      size_t start=0, end;
      while ((end=sent[i].find('\n',start))!=std::string::npos){
        std::cout<<i<<sent[i].substr(start,end-start)<<"\n";
        start=end+1;
      }
    }
    std::cout<<"."<<std::endl;
  }
  return 0;
}
int main(int argc,char **argv){
  assert(startChat());
  if (argc>1 && !strcmp(argv[1],"bridge")) return bridge();
  ChatConnection a{},b{},c{},d{};
  a.fd=a.ip=a.serial=1;b.fd=b.ip=b.serial=2;c.fd=c.ip=c.serial=3;d.fd=d.ip=d.serial=4;
  send(a,"{");
  assert(got(1,"Invalid"));
  send(a,std::string(1500,'a'));
  assert(got(1,"Invalid"));
  send(a,R"({"t":"stats"})");
  assert(got(1,"Sign in"));
  login(a,"Ada",true);login(b,"Bob");login(c,"Cat");
  assert(validCode("483926",false) && !validCode("483926",true));
  assert(!validCode("12345",false) && !validCode("123 56",false));
  send(a,R"({"t":"password","kind":"wifi","code":"abcdefghijklmnop"})");
  assert(!busy && got(1,"Invalid"));
  send(a,R"({"t":"password","kind":"admin","code":"483926"})");
  assert(!busy && got(1,"16"));
  send(b,R"({"t":"clear"})");
  assert(got(2,"Administrator"));
  send(a,R"({"t":"stats"})");
  assert(got(1,"heap"));
  send(a,R"({"t":"create","name":"Cabin","desc":"Testing","ttl":30,"limit":2})");
  assert(got(1,"invite") && !got(2,"Cabin"));
  send(c,R"({"t":"msg","seq":1,"room":2,"text":"spoof"})");
  assert(got(3,"unavailable") && !got(1,"spoof"));
  send(b,std::string("{\"t\":\"join\",\"code\":\"")+rooms[1].code+"\"}");
  assert(got(2,"joined"));
  send(b,R"({"t":"msg","seq":1,"room":2,"text":"<img onerror=x>"})");
  assert(got(1,"onerror") && got(2,"onerror") && !got(3,"onerror"));
  send(b,R"({"t":"msg","seq":1,"room":1,"text":"duplicate"})");
  assert(got(2,"repeated"));
  send(b,R"({"t":"msg","seq":2,"to":3,"text":"private"})");
  assert(!got(1,"private") && got(2,"private") && got(3,"private"));
  send(a,R"({"t":"msg","seq":1,"room":1,"text":"hello"})");
  assert(got(3,"hello"));
  send(c,R"({"t":"msg","seq":1,"room":1,"reply":2,"text":"leak"})");
  assert(got(3,"no longer"));
  std::string token=attached(b)->token;
  departed(b);
  send(d,"{\"t\":\"resume\",\"token\":\""+token+"\"}");
  assert(attached(d) && got(4,"private") && token!=attached(d)->token);
  send(b,"{\"t\":\"resume\",\"token\":\""+token+"\"}");
  assert(got(2,"expired"));
  clockSeconds+=35;
  maintainChat();
  assert(!logbook[1].id && logbook[2].id);
  for(int i=10;i<=18;i++)
    send(a,"{\"t\":\"msg\",\"room\":1,\"seq\":"+std::to_string(i)+",\"text\":\"repeat\"}");
  assert(got(1,"Slow down"));
  send(a,R"({"t":"kick","id":3})");
  assert(!attached(c) && !logbook[2].id);
  clockSeconds+=7201;
  maintainChat();
  assert(!attached(a) && !attached(d) && !rooms[1].id);
  std::cout<<"Chat dispatcher checks passed\n";
}
