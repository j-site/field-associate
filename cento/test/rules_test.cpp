// 実行: npm は不要。 sh test/run.sh
#include "../firmware/cento_rules.h"
#include <cstdio>
#include <functional>
using namespace cento;
static int fails = 0, count = 0;
#define CHECK(x) do { if (!(x)) { printf("  NG %s:%d %s\n", __FILE__, __LINE__, #x); fails++; } } while (0)

struct Home {
  Rules r; uint32_t t; int locks = 0, off = 0, on = 0, ac = 0; Beep top = Beep::NONE; bool jam = false;
  explicit Home(uint32_t t0 = 1000) : r(t0), t(t0) {}
  void run(uint32_t ms) {
    top = Beep::NONE;
    for (uint32_t e = 0; e < ms; e += 500) {
      t += 500; Actions a = r.tick(t);
      for (int i = 0; i < LOCKS; i++) if (a.lock[i]) {
        CHECK(r.door() == Contact::CLOSED);  // どの場面でも、開いたドアには施錠しない
        locks++; if (!jam) r.on_lock(i, LockState::LOCKED, t);
      }
      off += a.light_off; on += a.light_on; ac += a.ac_off; if (a.beep > top) top = a.beep;
    }
  }
  void locked() { for (int i = 0; i < LOCKS; i++) r.on_lock(i, LockState::LOCKED, t); }
  void unlocked() { for (int i = 0; i < LOCKS; i++) r.on_lock(i, LockState::UNLOCKED, t); }
  void windows(bool o) { for (int i = 0; i < WINDOWS; i++) r.on_window(i, o, t); }
  void ready() { r.on_door(true, t); r.on_door(false, t); windows(false); locked(); run(1000); locks = off = on = ac = 0; }
  void go_out() { r.on_button(t); run(1000); unlocked(); r.on_door(true, t); run(4000); r.on_door(false, t); run(8000); }
};
static void test(const char *n, std::function<void()> f) { int b = fails; f(); count++; printf("%s %s\n", fails == b ? "ok" : "NG", n); }

int main() {
  test("閉めて5秒で2つとも施錠する", [] { Home h; h.ready(); h.unlocked(); h.r.on_door(true, h.t); h.run(3000); h.r.on_door(false, h.t); h.run(4000); CHECK(h.locks == 0); h.run(2000); CHECK(h.locks == 2); });
  test("ドアが開いている間は施錠しない", [] { Home h; h.ready(); h.unlocked(); h.r.on_door(true, h.t); h.run(600000); CHECK(h.locks == 0); });
  test("起動直後でドアが未確認なら施錠しない", [] { Home h; h.unlocked(); h.run(600000); CHECK(h.locks == 0); });
  test("解錠だけして開けないと60秒で施錠", [] { Home h; h.ready(); h.unlocked(); h.run(55000); CHECK(h.locks == 0); h.run(6000); CHECK(h.locks == 2); });
  test("施錠できないと3回で止めて知らせる", [] { Home h; h.ready(); h.jam = true; h.r.on_lock(0, LockState::UNLOCKED, h.t); h.r.on_door(true, h.t); h.run(1000); h.r.on_door(false, h.t); h.run(120000); CHECK(h.locks == 3); CHECK(h.top == Beep::ALARM); h.run(600000); CHECK(h.locks == 3); });
  test("ドアの開けっぱなしを3分で1回知らせる", [] { Home h; h.ready(); h.r.on_door(true, h.t); h.run(170000); CHECK(h.top == Beep::NONE); h.run(15000); CHECK(h.top == Beep::WARN); h.run(600000); CHECK(h.top == Beep::NONE); });
  test("おでかけで施錠・消灯・エアコン停止", [] { Home h; h.ready(); h.go_out(); CHECK(h.r.mode() == Mode::AWAY); CHECK(h.locks == 2 && h.off == 1 && h.ac == 1); });
  test("窓が開いていると止め、もう一度押すと出られる", [] { Home h; h.ready(); h.r.on_window(1, true, h.t); h.r.on_button(h.t); h.run(500); CHECK(h.r.mode() == Mode::HOME && h.top == Beep::WARN); CHECK(h.r.message() == "窓2 が開いています"); h.r.on_button(h.t); CHECK(h.r.mode() == Mode::LEAVING); });
  test("警告から30秒過ぎると、また止める", [] { Home h; h.ready(); h.r.on_window(1, true, h.t); h.r.on_button(h.t); h.run(31000); h.r.on_button(h.t); CHECK(h.r.mode() == Mode::HOME); });
  test("押したのに出ないと3分で在宅に戻る", [] { Home h; h.ready(); h.r.on_button(h.t); h.run(181000); CHECK(h.r.mode() == Mode::HOME && h.off == 0 && h.ac == 0); });
  test("帰宅の解錠で在宅になり、警報は鳴らない", [] { Home h; h.ready(); h.go_out(); h.run(3600000); h.r.on_door(true, h.t); h.run(2000); h.unlocked(); h.run(20000); CHECK(h.r.mode() == Mode::HOME && h.on == 1); CHECK(h.top != Beep::ALARM); });
  test("解錠なしでドアが開くと警報", [] { Home h; h.ready(); h.go_out(); h.run(60000); h.r.on_door(true, h.t); h.run(12000); CHECK(h.top == Beep::ALARM); });
  test("留守中に窓が開くと警報", [] { Home h; h.ready(); h.go_out(); h.r.on_window(0, true, h.t); h.run(500); CHECK(h.top == Beep::ALARM); });
  test("留守中の動きは2分後から、10分に1回だけ", [] { Home h; h.ready(); h.go_out(); h.r.on_motion(h.t); h.run(500); CHECK(h.top == Beep::NONE); h.run(130000); h.r.on_motion(h.t); h.run(500); CHECK(h.top == Beep::ALARM); h.r.on_motion(h.t); h.run(500); CHECK(h.top == Beep::NONE); });
  test("在宅中の動きでは鳴らない", [] { Home h; h.ready(); h.run(600000); h.r.on_motion(h.t); h.run(500); CHECK(h.top == Beep::NONE); });
  test("おやすみはすぐ施錠して消灯", [] { Home h; h.ready(); h.unlocked(); h.r.on_remote(true, h.t); h.run(500); CHECK(h.locks == 2 && h.off == 1 && h.r.mode() == Mode::NIGHT); });
  test("ドアが開いていると、おやすみは知らせるだけ", [] { Home h; h.ready(); h.unlocked(); h.r.on_door(true, h.t); h.r.on_remote(true, h.t); h.run(500); CHECK(h.locks == 0 && h.top == Beep::WARN && h.r.mode() == Mode::HOME); });
  test("鍵の通信が切れて戻っても、帰宅と間違えない", [] { Home h; h.ready(); h.go_out(); h.r.on_lock(0, LockState::UNKNOWN, h.t); h.run(61000); CHECK(h.top == Beep::WARN); h.r.on_lock(0, LockState::UNLOCKED, h.t); CHECK(h.r.mode() == Mode::AWAY); h.run(61000); CHECK(h.r.all_locked()); });
  test("49日で時計が一周しても動く", [] { Home h(0xFFFFFFFFu - 4000); h.ready(); h.unlocked(); h.r.on_door(true, h.t); h.run(2000); h.r.on_door(false, h.t); h.run(7000); CHECK(h.locks == 2); });
  printf("%d件中 失敗%d\n", count, fails); return fails != 0;
}
