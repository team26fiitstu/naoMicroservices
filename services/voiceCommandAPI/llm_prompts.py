"""Task prompts, structured input validation and model result validation."""

import math

from pose_registry import POSES

MAX_TRANSCRIPT_LENGTH = 4000
MAX_FRAMES = 10000
JOINT_NAMES = {
    "LShoulderPitch", "LShoulderRoll", "LElbowRoll", "LElbowYaw", "LWristYaw",
    "RShoulderPitch", "RShoulderRoll", "RElbowRoll", "RElbowYaw", "RWristYaw",
    "LHipRoll", "LHipPitch", "LKneePitch", "LAnklePitch", "LAnkleRoll",
    "RHipRoll", "RHipPitch", "RKneePitch", "RAnklePitch", "RAnkleRoll",
    "HeadYaw", "HeadPitch",
}
REQUEST_FIELDS = {
    "voice_commands": {"transcript"},
    "edit_command": {"transcript", "frame_count"},
    "exercise_description": {"frames"},
    "calorie_estimate": {"frames"},
}

DESCRIPTION_PROMPT = (
    "You are a fitness expert. Given NAO humanoid robot joint angle data for a physical exercise, "
    "write a short 1–2 sentence description in Slovak of what the exercise looks like and which "
    'body parts it involves. Return ONLY a JSON object: {"description": "<text>"}. '
    "Be concise and natural. Keep the description within 500 characters."
)
CALORIES_PROMPT = (
    "You are a fitness expert. Given NAO humanoid robot joint angle data for a physical exercise, "
    "estimate the calories a person would burn performing this exercise once. "
    'Return ONLY a JSON object: {"calories": <number>}. Round to one decimal place.'
)


def finite_number(value):
    try:
        return type(value) in (int, float) and math.isfinite(value)
    except OverflowError:
        return False


def motion_summary(frames):
    if not isinstance(frames, list) or not 1 <= len(frames) <= MAX_FRAMES:
        raise ValueError(f"'frames' must contain 1 to {MAX_FRAMES} frames")
    ranges = {}
    for frame in frames:
        if not isinstance(frame, dict) or set(frame) != {"angles"}:
            raise ValueError("each frame must contain only 'angles'")
        angles = frame["angles"]
        if not isinstance(angles, dict) or not angles or not set(angles) <= JOINT_NAMES:
            raise ValueError("'angles' must contain known NAO joint names")
        for joint, value in angles.items():
            if not finite_number(value):
                raise ValueError("joint angles must be finite numbers")
            low, high = ranges.get(joint, (value, value))
            ranges[joint] = min(low, value), max(high, value)
    joints = []
    for joint, (low, high) in ranges.items():
        difference = high - low
        if not finite_number(difference):
            raise ValueError("joint ranges must be finite numbers")
        joints.append(f"{joint}: {difference:.2f} rad")
    return f"Exercise has {len(frames)} keyframes. Joint range-of-motion: {', '.join(joints)}."


def build_messages(task, body):
    if not isinstance(body, dict) or set(body) != REQUEST_FIELDS[task]:
        fields = ", ".join(sorted(REQUEST_FIELDS[task]))
        raise ValueError(f"request must contain only these fields: {fields}")

    if task in ("exercise_description", "calorie_estimate"):
        prompt = DESCRIPTION_PROMPT if task == "exercise_description" else CALORIES_PROMPT
        return prompt, motion_summary(body["frames"])

    transcript = body["transcript"]
    if not isinstance(transcript, str) or not transcript.strip() or len(transcript) > MAX_TRANSCRIPT_LENGTH:
        raise ValueError(f"'transcript' must be a non-empty string of at most {MAX_TRANSCRIPT_LENGTH} characters")
    pose_keys = ", ".join(POSES)
    if task == "voice_commands":
        return (
            "You are a voice command parser for a NAO robot. The user speaks pose names "
            "(possibly in Slovak or with speech recognition errors). Map what they said to one or more "
            f"of these exact command keys: {pose_keys}. Return ONLY a JSON object: "
            '{"commands": ["key1", "key2", ...]}. If nothing matches, return {"commands": []}. '
            "Preserve the order the user mentioned them.",
            transcript,
        )

    frame_count = body["frame_count"]
    if type(frame_count) is not int or not 1 <= frame_count <= MAX_FRAMES:
        raise ValueError(f"'frame_count' must be an integer from 1 to {MAX_FRAMES}")
    return (
        "You are a voice command parser for an exercise frame editor. "
        "The user speaks Slovak (or mixed Slovak/English). "
        f"They have {frame_count} frames numbered 1 to {frame_count}.\n\n"
        f"Valid pose keys: [{pose_keys}].\n"
        "Slovak→key hints: drep→crouch, úklon→bow, zamávaj/zamávajte→wave, stoj→stand, sed/sadni→sit, "
        "ruky hore→hands_up, t póza/t-póza/tpóza/tipos/depóza/te póza/tpose→t_pose, "
        "ukáž vpravo→point_right, ukáž vľavo→point_left.\n"
        'Slovak side words: pred/pred snímkou→"before", po/za/po snímke→"after".\n\n'
        "Return ONLY a JSON object with these fields:\n"
        '- "pose": one of the valid keys above, or null if you cannot identify the pose\n'
        f'- "frame": integer 1–{frame_count}, or null if not mentioned\n'
        '- "side": "before" or "after", or null if not mentioned\n\n'
        "No other text, only JSON.",
        transcript,
    )


def validate_result(task, result, body):
    """Return only task fields; reject model output that violates the task contract."""
    if task == "voice_commands":
        commands = result.get("commands")
        if not isinstance(commands, list) or any(not isinstance(cmd, str) for cmd in commands):
            raise ValueError("invalid commands")
        return {"commands": [cmd for cmd in commands if cmd in POSES]}

    if task == "edit_command":
        if not {"pose", "frame", "side"} <= result.keys():
            raise ValueError("missing edit command fields")
        pose, frame, side = result["pose"], result["frame"], result["side"]
        if pose is not None and (not isinstance(pose, str) or pose not in POSES):
            raise ValueError("invalid pose")
        if frame is not None and (type(frame) is not int or not 1 <= frame <= body["frame_count"]):
            raise ValueError("invalid frame")
        if side not in (None, "before", "after"):
            raise ValueError("invalid side")
        return {"pose": pose, "frame": frame, "side": side}

    if task == "exercise_description":
        description = result.get("description")
        if not isinstance(description, str) or not 1 <= len(description.strip()) <= 500:
            raise ValueError("invalid description")
        return {"description": description.strip()}

    calories = result.get("calories")
    if not finite_number(calories) or calories <= 0:
        raise ValueError("invalid calories")
    return {"calories": calories}
