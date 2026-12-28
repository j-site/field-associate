// チェント本体の「戸締まりの判断」。機器に触らない純粋な計算だけを置き、パソコンでも試験できるようにする。
// 決まり: 解錠の命令は、ここにも本体の設定にも持たせない。開けるのは顔認証・指紋・手だけ。
#pragma once
#include <cstdint>
#include <string>

namespace cento {

enum class Contact : uint8_t { UNKNOWN, CLOSED, OPEN };
enum class LockState : uint8_t { UNKNOWN, LOCKED, UNLOCKED };
enum class Mode : uint8_t { HOME, LEAVING, AWAY, NIGHT };
enum class Beep : uint8_t { NONE, OK, WARN, ALARM };

constexpr int LOCKS = 2;
constexpr int WINDOWS = 3;

constexpr uint32_t LOCK_AFTER_CLOSE = 5000;      // ドアを閉めてから施錠まで
constexpr uint32_t LOCK_WITHOUT_OPEN = 60000;    // 解錠したのにドアを開けないとき
constexpr uint32_t LOCK_RETRY = 15000;           // 施錠をやり直す間隔
constexpr int LOCK_TRIES = 3;
constexpr uint32_t DOOR_LEFT_OPEN = 180000;      // 閉め忘れの知らせ
constexpr uint32_t LEAVE_TIMEOUT = 180000;       // おでかけを押したのに出ないとき
constexpr uint32_t WINDOW_CONFIRM = 30000;       // 窓の警告のあと、もう一度押せば出かけられる時間
constexpr uint32_t UNLOCK_GRACE = 10000;         // 留守中にドアが開いたとき、解錠の知らせを待つ時間
constexpr uint32_t MOTION_GRACE = 120000;        // 出かけた直後の動きは数えない
constexpr uint32_t MOTION_REPEAT = 600000;       // 動きの知らせをくり返す間隔
constexpr uint32_t LOCK_SILENT = 60000;          // 鍵と通信できないと知らせるまで

struct Actions {
  bool lock[LOCKS] = {false, false};
  bool light_off = false;
  bool light_on = false;
  bool ac_off = false;
  Beep beep = Beep::NONE;
  bool notify = false;  // message を記録・通知する
};

class Rules {
 public:
  explicit Rules(uint32_t now = 0) { begin(now); }

  void begin(uint32_t now) {
    for (int i = 0; i < LOCKS; i++) lock_at_[i] = now;
  }

  Mode mode() const { return mode_; }
  Contact door() const { return door_; }
  Contact window(int i) const { return window_[i]; }
  LockState lock_state(int i) const { return lock_[i]; }
  const std::string &message() const { return message_; }

  bool all_locked() const {
    for (auto s : lock_)
      if (s != LockState::LOCKED) return false;
    return true;
  }

  void on_door(bool open, uint32_t now) {
    Contact next = open ? Contact::OPEN : Contact::CLOSED;
    if (next == door_) return;
    door_ = next;
    door_at_ = now;
    door_alerted_ = false;
    for (int i = 0; i < LOCKS; i++) {
      tries_[i] = 0;
      if (open) opened_since_unlock_[i] = true;
    }
    if (open && mode_ == Mode::LEAVING) went_out_ = true;
    if (open && mode_ == Mode::AWAY) {
      intrusion_wait_ = true;
      intrusion_at_ = now;
    }
  }

  void on_window(int i, bool open, uint32_t) {
    if (i < 0 || i >= WINDOWS) return;
    Contact next = open ? Contact::OPEN : Contact::CLOSED;
    bool opened = open && window_[i] != Contact::OPEN;
    window_[i] = next;
    if (opened && mode_ == Mode::AWAY) say("留守中に窓" + std::to_string(i + 1) + "が開きました", Beep::ALARM);
  }

  void on_lock(int i, LockState s, uint32_t now) {
    if (i < 0 || i >= LOCKS || s == lock_[i]) return;
    LockState before = lock_[i];
    lock_[i] = s;
    lock_at_[i] = now;
    silent_alerted_[i] = false;
    if (s == LockState::LOCKED) tries_[i] = 0;
    if (s != LockState::UNLOCKED) return;
    tries_[i] = 0;
    opened_since_unlock_[i] = door_ == Contact::OPEN;
    // 通信が戻っただけの「開いている」を、帰宅と間違えない
    if (before != LockState::LOCKED) return;
    if (mode_ == Mode::AWAY || mode_ == Mode::NIGHT) {
      intrusion_wait_ = false;
      pending_.light_on = true;
      bool away = mode_ == Mode::AWAY;
      mode_ = Mode::HOME;
      if (away) say("おかえりなさい", Beep::OK);
    }
  }

  void on_button(uint32_t now) {
    if (mode_ == Mode::LEAVING) {
      mode_ = Mode::HOME;
      say("おでかけを取り消しました", Beep::OK);
      return;
    }
    if (mode_ == Mode::AWAY) {  // 家に残った人が押したとき
      mode_ = Mode::HOME;
      intrusion_wait_ = false;
      say("在宅に戻しました", Beep::OK);
      return;
    }
    std::string open, unknown;
    for (int i = 0; i < WINDOWS; i++) {
      if (window_[i] == Contact::OPEN) open += std::to_string(i + 1) + " ";
      if (window_[i] == Contact::UNKNOWN) unknown += std::to_string(i + 1) + " ";
    }
    bool confirmed = warned_ && now - warned_at_ < WINDOW_CONFIRM;
    warned_ = false;
    if (!open.empty() && !confirmed) {
      warned_ = true;
      warned_at_ = now;
      say("窓" + open + "が開いています", Beep::WARN);
      return;
    }
    mode_ = Mode::LEAVING;
    mode_at_ = now;
    went_out_ = door_ == Contact::OPEN;
    say(unknown.empty() ? "いってらっしゃい" : "窓" + unknown + "は未確認です", unknown.empty() ? Beep::OK : Beep::WARN);
  }

  // 枕元のリモコン。閉 = おやすみ、開 = 起きた（鍵は開けない）
  void on_remote(bool lock_pressed, uint32_t) {
    if (!lock_pressed) {
      if (mode_ == Mode::NIGHT) mode_ = Mode::HOME;
      pending_.light_on = true;
      return;
    }
    if (door_ != Contact::CLOSED) {
      say(door_ == Contact::OPEN ? "ドアが開いています" : "ドアが未確認です", Beep::WARN);
      return;
    }
    mode_ = Mode::NIGHT;
    night_lock_ = true;
    pending_.light_off = true;
    say("おやすみなさい", Beep::OK);
  }

  void on_motion(uint32_t now) {
    if (mode_ != Mode::AWAY || now - mode_at_ < MOTION_GRACE) return;
    if (motion_alerted_ && now - motion_at_ < MOTION_REPEAT) return;
    motion_alerted_ = true;
    motion_at_ = now;
    say("留守中に人の動きがあります", Beep::ALARM);
  }

  // 1秒に1回以上呼ぶ。返ってきたことだけを機器に行わせる
  Actions tick(uint32_t now) {
    Actions a = pending_;
    pending_ = Actions();

    for (int i = 0; i < LOCKS; i++) {
      if (lock_[i] == LockState::UNKNOWN && !silent_alerted_[i] && now - lock_at_[i] >= LOCK_SILENT) {
        silent_alerted_[i] = true;
        say("鍵" + std::to_string(i + 1) + "と通信できません", Beep::WARN);
      }
      if (should_lock(i, now)) {
        if (tries_[i] == LOCK_TRIES) {
          tries_[i]++;
          say("鍵" + std::to_string(i + 1) + "を閉められません", Beep::ALARM);
        } else {
          tries_[i]++;
          tried_at_[i] = now;
          a.lock[i] = true;
        }
      }
    }
    night_lock_ = false;

    if (door_ == Contact::OPEN && !door_alerted_ && now - door_at_ >= DOOR_LEFT_OPEN) {
      door_alerted_ = true;
      say("ドアが開いたままです", Beep::WARN);
    }

    if (mode_ == Mode::LEAVING) {
      if (went_out_ && door_ == Contact::CLOSED && all_locked()) {
        mode_ = Mode::AWAY;
        mode_at_ = now;
        motion_alerted_ = false;
        a.light_off = true;
        a.ac_off = true;
        say("戸締まりしました", Beep::OK);
      } else if (!went_out_ && now - mode_at_ >= LEAVE_TIMEOUT) {
        mode_ = Mode::HOME;
        say("在宅に戻しました", Beep::NONE);
      }
    }

    if (intrusion_wait_ && now - intrusion_at_ >= UNLOCK_GRACE) {
      intrusion_wait_ = false;
      if (mode_ == Mode::AWAY) say("留守中にドアが開きました", Beep::ALARM);
    }

    if (pending_.beep > a.beep) a.beep = pending_.beep;
    a.notify = a.notify || pending_.notify;
    pending_ = Actions();
    return a;
  }

 private:
  bool should_lock(int i, uint32_t now) const {
    // ドアが閉まっていると確かめられないうちは、絶対に施錠しない（かんぬきがドア枠に当たるため）
    if (door_ != Contact::CLOSED || lock_[i] != LockState::UNLOCKED) return false;
    if (tries_[i] > LOCK_TRIES) return false;
    if (tries_[i] > 0) return now - tried_at_[i] >= LOCK_RETRY;
    if (night_lock_) return true;
    if (opened_since_unlock_[i]) return now - door_at_ >= LOCK_AFTER_CLOSE;
    return now - lock_at_[i] >= LOCK_WITHOUT_OPEN;
  }

  void say(const std::string &m, Beep b) {
    // 同時に起きたときは、重い知らせを画面に残す
    if (!pending_.notify || b >= pending_.beep) message_ = m;
    if (b > pending_.beep) pending_.beep = b;
    pending_.notify = true;
  }

  Mode mode_ = Mode::HOME;
  uint32_t mode_at_ = 0;
  Contact door_ = Contact::UNKNOWN;
  uint32_t door_at_ = 0;
  bool door_alerted_ = false;
  Contact window_[WINDOWS] = {Contact::UNKNOWN, Contact::UNKNOWN, Contact::UNKNOWN};
  LockState lock_[LOCKS] = {LockState::UNKNOWN, LockState::UNKNOWN};
  uint32_t lock_at_[LOCKS] = {0, 0};
  uint32_t tried_at_[LOCKS] = {0, 0};
  int tries_[LOCKS] = {0, 0};
  bool opened_since_unlock_[LOCKS] = {false, false};
  bool silent_alerted_[LOCKS] = {false, false};
  bool night_lock_ = false;
  bool went_out_ = false;
  bool warned_ = false;
  uint32_t warned_at_ = 0;
  bool intrusion_wait_ = false;
  uint32_t intrusion_at_ = 0;
  bool motion_alerted_ = false;
  uint32_t motion_at_ = 0;
  Actions pending_;
  std::string message_ = "はじめまして";
};

inline Rules rules;

}  // namespace cento
