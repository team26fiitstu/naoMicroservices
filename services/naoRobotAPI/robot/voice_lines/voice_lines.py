# -*- coding: utf-8 -*-
import os
from naoqi import ALProxy
import time
from flask import g
import string


def set_to_nao_speed_range(current_speed):
    if 0 > int(current_speed) > 100:
        raise Exception("Exceeded allowed limits")
    return int(int(current_speed) * 350 / 100 + 50)

def set_voice_lines(voice_lines_config):
    if "speech_proxy" not in g:
        NAO_IP = os.environ.get("NAO_IP", "127.0.0.1")
        NAO_PORT = int(os.environ.get("NAO_PORT", 9559))
        g.speech_proxy = ALProxy("ALTextToSpeech", NAO_IP, NAO_PORT)
    if "speed" in voice_lines_config:
        g.speech_proxy.setParameter("speed", int(set_to_nao_speed_range(voice_lines_config["speed"])))
    elif "lang" not in voice_lines_config or voice_lines_config["lang"] == "English":
        g.speech_proxy.setParameter("speed", 80)
    elif voice_lines_config["lang"] == "sk":
        g.speech_proxy.setParameter("speed", 100)

    lang = voice_lines_config["lang"] if "lang" in voice_lines_config else "English"
    lang = "English" if not lang else lang

    lines = lines_to_say(voice_lines_config)
    if not lines:
        print("Voice lines are not available in config")
    for wait, text in lines:
        if wait:
            time.sleep(float(wait))
        say(text, lang)


# marks frame without text in older configs
NO_VOICE_TEXT = "Nothing so far"


def has_text(text):
    return bool(text) and text.strip() not in ("", NO_VOICE_TEXT)


# (wait, text) pairs; list first like web editor, extractedText of recorded configs holds same lines joined without pauses
def lines_to_say(voice_lines_config):
    lines = [(line.get("wait"), line.get("translation"))
             for _, line in sorted((voice_lines_config.get("voice_lines_configs") or {}).items())]
    lines = [(wait, text) for wait, text in lines if has_text(text)]
    if lines or not has_text(voice_lines_config.get("extractedText")):
        return lines
    return [(voice_lines_config.get("wait"), voice_lines_config["extractedText"])]


def say(text, lang):
    try:
        g.speech_proxy.say("" + unicode(text).encode('utf8', 'replace'), lang)
    except:
        g.speech_proxy.say(text.encode('utf8', 'replace'), lang.encode('utf8', 'replace'))
 