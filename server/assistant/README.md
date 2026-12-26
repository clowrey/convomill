# The assistant

Works only when you have set one up. [What is sent where](../../docs/running.md#the-assistant).

**Begin with** [voice_assistant.py](voice_assistant.py).

## Talking with it

| | |
|---|---|
| [voice_assistant.py](voice_assistant.py) | what it is told, and what it can do |
| [claude_client.py](claude_client.py)<br>[claude_key.py](claude_key.py) | Claude, by its program or by a key |
| [ai_keys.py](ai_keys.py) | where keys are kept |
| [ai_costs.py](ai_costs.py) | what it has cost |
| [chat_sessions.py](chat_sessions.py) | what was said before |
| [audio_io.py](audio_io.py) | microphone and loudspeaker |
| [dictation.py](dictation.py) | what is said, in words while it is said |
| [live_words.py](live_words.py) | what is being made, in words while it is written |

## What it can make

| | |
|---|---|
| [part_python.py](part_python.py) | a part in Python |
| [part_features.py](part_features.py)<br>[cad_cam_engine.py](cad_cam_engine.py) | a part from a list of holes and pockets |
| [plan_change.py](plan_change.py) | another way to cut the open part |

## For other programs, and for developers

| | |
|---|---|
| [ai_bridge.py](ai_bridge.py) | lets other programs ask the machine |
| [dev_agent.py](dev_agent.py) | changes the code itself; off unless somebody turns it on |
