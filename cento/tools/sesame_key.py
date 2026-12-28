#!/usr/bin/env python3
"""SESAMEアプリのQRコード（オーナー鍵・マネージャー鍵）の文字列から、secret を取り出す。

使い方: python3 tools/sesame_key.py     （そのあと ssm:// で始まる文字列を貼る。画面には残さない）
鍵そのものなので、外部のサイトには貼らない。ネットにはつながない。
"""
import base64
import getpass
import sys
from urllib.parse import unquote, urlsplit


def secret_of(uri: str) -> str:
    parts = urlsplit(uri.strip())
    if parts.scheme != "ssm":
        raise ValueError("ssm:// で始まる文字列ではありません")
    # parse_qs は + を空白に変えてしまうので使わない
    query = dict(p.split("=", 1) for p in parts.query.split("&") if "=" in p)
    if query.get("t") != "sk" or "sk" not in query:
        raise ValueError("鍵のQRコードではありません")
    raw = base64.b64decode(unquote(query["sk"]), validate=True)
    if len(raw) < 17:
        raise ValueError("鍵の情報が足りません")
    return raw[1:17].hex()


if __name__ == "__main__":
    # 部品ソフトの説明書にある例で、毎回確かめてから使う
    sample = "ssm://UI?t=sk&sk=BQECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUm&l=1&n=x"
    assert secret_of(sample) == "0102030405060708090a0b0c0d0e0f10"
    if "--test" in sys.argv:
        print("ok 鍵の取り出し")
        sys.exit()
    try:
        print("secret:", secret_of(getpass.getpass("QRコードの文字列: ")))
    except ValueError as e:
        sys.exit(f"読み取れません: {e}")
