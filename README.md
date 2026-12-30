# Dusk Light

A bedroom light that goes from bright white to deep red on its own over the three hours before you sleep.

It is a small program you run at home. It talks to a Matter ceiling light directly over your own network and gives you a page to open on your phone. No cloud, no account.

[中文说明](README.zh-CN.md)

![An evening played fast: the room goes from white to warm to red](media/demo-en.gif)

[Watch it as a video](media/demo-en.mp4). The room is drawn, the schedule moving it is the real one.

## Try it in a minute, no lamp needed

```bash
git clone https://github.com/hjinhao066/dusk-light.git
cd dusk-light
npm run demo
```

Open http://127.0.0.1:8795 and press **Play an evening**. The demo has a simulated lamp, needs Node 22.13 or later, and installs nothing.

## Why

I wanted my room to get darker and warmer before bed without me having to remember. Smart-light apps can switch scenes at a set time, but I wanted a slope, not a switch, and I wanted it to know when to leave me alone. It moves a few percent at a time. The one moment you can see is the change to red, two hours in.

## What it does

- **Evening fade.** Bright white, then warm white, then red, ending at your bedtime. It only ever goes darker and warmer.
- **Steps aside.** Change the light yourself, from the page, a voice assistant or the wall switch, and the fade waits an hour. Or skip tonight.
- **Knows about late calls.** Point it at a calendar file. Five minutes before a call the room goes bright, and the fade starts over ten minutes after it ends.
- **Night trips.** Switch the light on at 2 am and you get dim red, not full white.
- **Wind down.** One tap, ten minutes from whatever the light is doing now to deep red.
- **Sunrise, lights out, fade to off**, each with its own time.
- **Scenes that remember.** Drag Movie to 8% once and it is 8% next time.
- **Leaving and arriving.** Two phone shortcuts switch the light off when you go and bring it back when you return.
- **For company:** party, karaoke, friends, and a mode that follows music through your phone's microphone. Only loudness and beats leave the phone, never sound.

The page is in English or Chinese, following your browser.

## Set it up with a real light

You need a color light that supports [Matter](https://csa-iot.org/all-solutions/matter/), already added to an app such as Apple Home or Google Home, and a computer that stays on. A Thread light also needs the border router it already uses.

1. `npm install`
2. In the app that controls the light now, find the light's settings and turn on pairing mode (Apple Home) or linked Matter apps (Google Home). You get an 11-digit code. Your current app keeps working.
3. `npm run pair -- 12345678901`
4. `npm start`, then open `http://<that computer's address>:8795` on your phone and add it to your home screen.

To keep it running, use whatever your system has: launchd, systemd, Task Scheduler or pm2.

**What it has been run on.** One light so far, the Govee H60A1 ceiling light in my bedroom, by the private version this came from, since mid-December. Pairing and control in this public version were checked against a virtual Matter light. If yours behaves oddly, please open an issue with the model.

## Settings

Times and switches are on the page. Everything about your setup goes in an optional `settings.json`, see [settings.example.json](settings.example.json):

| Key | What it is |
|---|---|
| `name` | Title on the page |
| `port`, `host` | Where the page is served. `0.0.0.0` means your whole home network |
| `hosts` | Extra names the page may be opened under. IP addresses, plain computer names, `.local` and `.ts.net` always work |
| `timezone` | Such as `Europe/Berlin`. Default: the computer's |
| `minKelvin`, `maxKelvin` | The white range of your light |
| `calendarFile` | Path to a JSON file, below |
| `meetingPattern` | Which event titles count as calls, as a regular expression. Default: zoom, meeting, interview, call and a few more |
| `govee` | Optional, only for the scenes built into Govee lights: `sku` and `device`, with the key in `data/govee-key.txt`. Those scenes go through Govee's cloud |

The calendar is a plain file, so anything can write it:

```json
[{ "id": "1", "date": "2027-01-15", "start": "20:00", "end": "21:00", "title": "Zoom with Sam" }]
```

**Leaving and arriving on iPhone:** in Shortcuts, make an automation for *Leave* and one for *Arrive*, each with *Get Contents of URL*: `http://<address>:8795/api/presence`, method POST, JSON body `state` = `away` or `home`. The phone has to be able to reach the computer when it is not on your Wi-Fi, for example over a VPN such as Tailscale.

## Keep it at home

**There is no password.** Anyone who can open the page can control the light. Run it on your home network or a VPN, never on the open internet.

## About the red light

The timing follows the evening advice in [Brown et al. 2022](https://journals.plos.org/plosbiology/article?id=10.1371/journal.pbio.3001571): from at least three hours before bed, keep light at the eye under 10 lux (melanopic EDI). That paper is about brightness and says nothing about red bulbs. Ending in red is my own taste, and I have not measured my room with a light meter. This is a light, not a treatment.

To change the curve, edit [evening.mjs](evening.mjs). It is one short function.

## Development

Plain JavaScript, no build step. `server.mjs` holds the schedule, scenes and API, `lamp.mjs` the real and the simulated light, `evening.mjs` and `winddown.mjs` the two curves, `public/` the page.

`npm test` runs whole evenings against the simulated light with a sped-up clock, about 20 seconds in all.

## License

[MIT](LICENSE), © 2026 Jinhao Hu. Not affiliated with Govee, Apple or Google. I described what I wanted and lived with it; Claude Code wrote the code.
