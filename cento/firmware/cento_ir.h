// エアコンの「停止」の信号を1つ覚えて、電源を切っても忘れないようにする。
#pragma once
#include "esphome/core/hal.h"
#include "esphome/core/preferences.h"
#include <cstdlib>
#include <vector>

namespace cento {

class LearnedCode {
 public:
  static constexpr size_t MAX = 700;
  static constexpr uint32_t WINDOW = 20000;  // 長押しのあと、信号を待つ時間

  void load() {
    pref_ = esphome::global_preferences->make_preference<Saved>(0x43454E54);
    if (!pref_.load(&saved_) || saved_.size > MAX) saved_.size = 0;
  }
  void start(uint32_t now) { learning_ = true; since_ = now; }
  bool learning() const { return learning_; }
  bool ready() const { return saved_.size > 0; }

  bool expired(uint32_t now) {
    if (!learning_ || now - since_ < WINDOW) return false;
    learning_ = false;
    return true;
  }

  bool learn(const std::vector<int32_t> &x, uint32_t now) {
    // 短い信号は、照明などのノイズとみなして捨てる
    if (!learning_ || now - since_ >= WINDOW || x.size() < 20 || x.size() > MAX) return false;
    for (auto v : x)
      if (std::abs(v) > 32767) return false;
    for (size_t i = 0; i < x.size(); i++) saved_.us[i] = (int16_t) x[i];
    saved_.size = x.size();
    learning_ = false;
    return pref_.save(&saved_) && esphome::global_preferences->sync();
  }

  std::vector<int32_t> code() const { return std::vector<int32_t>(saved_.us, saved_.us + saved_.size); }

 private:
  struct Saved {
    uint16_t size = 0;
    int16_t us[MAX] = {};
  };
  Saved saved_;
  esphome::ESPPreferenceObject pref_;
  bool learning_ = false;
  uint32_t since_ = 0;
};

inline LearnedCode aircon;

}  // namespace cento
