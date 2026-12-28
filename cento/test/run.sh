#!/bin/sh
# 判断の試験と、解錠の命令が紛れていないかの確認
set -e
cd "$(dirname "$0")"
out=$(mktemp)
g++ -std=c++17 -Wall -Wextra -Werror rules_test.cpp -o "$out"
"$out"
rm -f "$out"
# 状態を読むだけの「== LOCK_STATE_UNLOCKED」は対象外。命令になる書き方をすべて止める
check() {
  ! grep -nE "unlock *\(|lock\.(unlock|open)|lock_[0-9]\)?(\.|->)(open|make_call|control|perform)|make_call|set_state|platform: *web_server|^ *(api|web_server|mqtt):" "$@"
}
check ../firmware/*.yaml ../firmware/*.h || { echo "NG 解錠につながる書き方があります"; exit 1; }
echo "ok 解錠の命令は入っていない"
# 検査そのものが働くか、わざと入れて確かめる
bad=$(mktemp)
for line in 'id(lock_1).unlock();' '- lock.unlock: lock_1' '- lock.open: lock_1' 'id(lock_2).open();' 'id(lock_1).make_call().set_state(x);' 'web_server:'; do
  echo "$line" > "$bad"
  if check "$bad" > /dev/null; then echo "NG 検査が見逃す: $line"; exit 1; fi
done
rm -f "$bad"
echo "ok 解錠の検査が働いている"
