import './style.scss'
import 'maplibre-gl/dist/maplibre-gl.css'
import {
  addProtocol,
  Map,
  setWorkerUrl,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { Protocol } from 'pmtiles'
import { VfxJumpControl } from 'maplibre-vfx-jump'
import { jumpTransitions } from './jump-transitions'
import {
  ListItem,
  Release,
  Track,
  fetchAllReleases,
  fetchReleaseById,
} from './otherman-records'
import 'bootstrap'

setWorkerUrl(workerUrl)

const linkBase = "https://www.otherman-records.com/releases/"
const proxyURL = "https://proxy.smellman.org/proxy/"

let currentRelease: Release | null = null
let currentTrack: Track | null = null
let currentTrackIndex = 0
let currentUrl = ""
let currentTitle = ""
let currentLink = ""

const styleUrl = "https://tile.openstreetmap.jp/styles/maptiler-toner-ja/style.json"
const pmtilesUrl = "https://tile.openstreetmap.jp/static/planet.pmtiles"
let pmtilesProtocol = new Protocol()
addProtocol('pmtiles', pmtilesProtocol.tile)

let style: any = null
fetch(styleUrl).then(res=> res.json()).then(async json => {
  style = json
  style['sources']['openmaptiles'] = {
    type: "vector",
    url: "pmtiles://" + pmtilesUrl,
    attribution: '<a href="https://openmaptiles.org/" target="_blank">© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap contributors</a>',
  }
  style['sky'] = {
    "sky-color": "#199EF3",
    "sky-horizon-blend": 0.5,
    "horizon-color": "#ffffff",
    "horizon-fog-blend": 0.5,
    "fog-color": "#0000ff",
    "fog-ground-blend": 0.5,
    "atmosphere-blend": [
        "interpolate",
        ["linear"],
        ["zoom"],
        0,
        1,
        10,
        1,
        12,
        0
    ]
  }

  const map = new Map({
    container: 'map',
    style: style,
    center: [139.767165, 35.680655], // Tokyo
    zoom: 16,
    pitch: 70,
    maxPitch: 85,
    hash: true,
  })
  const vfxJumpControl = new VfxJumpControl()
  map.addControl(vfxJumpControl)

  const context = new AudioContext()
  let musicBuffer: AudioBuffer | null = null
  const bins = 16
  const analyser = context.createAnalyser()
  const gainNode = context.createGain()
  gainNode.gain.value = 1.0 // default volume
  analyser.minDecibels = -90
  analyser.maxDecibels = -10
  analyser.smoothingTimeConstant = 0.05
  analyser.fftSize = bins * 2
  let bufferSource: AudioBufferSourceNode | null = null
  let loaded = false
  let playing = false
  let moving = false
  let vjMode = false
  let waveMode = false
  const numberOfChannels = 2
  const sampleRate = 44100

  const playSilence = () => {
    const buf = context.createBuffer(numberOfChannels, 1, sampleRate)
    const src = context.createBufferSource()
    src.buffer = buf
    src.connect(context.destination)
    src.start(0)
  }

  const play = (buffer: AudioBuffer) => {
    bufferSource = context.createBufferSource()
    bufferSource.buffer = buffer
    bufferSource.loop = true
    bufferSource.connect(context.destination)
    bufferSource.connect(analyser)
    bufferSource.start(context.currentTime + 0.100)
  }

  let audio: HTMLAudioElement | null = null

  const turnOnVJMode = async () => {
    vjMode = true
    if (audio) {
      audio.pause()
      audio = null
    }
    if (bufferSource) {
      bufferSource.stop()
      bufferSource = null
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const streamSource = context.createMediaStreamSource(stream)
    streamSource.connect(gainNode)
    gainNode.connect(analyser)
    gainNode.gain.value = 1.0 // Set a default volume for VJ mode
    loaded = true
    musicBuffer = context.createBuffer(numberOfChannels, 1, sampleRate)
    playing = true
    play(musicBuffer)
    requestId = requestAnimationFrame(draw)
    // setInterval(() => {
    //   if (!moving) {
    //     moveToRandomLocation()
    //   }
    // }, 60000) // Jump to a random location after 60 seconds
  }

  const loadSound = (url: string) => {
    // play silent
    playSilence()

    // Streaming audio
    audio = new Audio(url)
    audio.crossOrigin = 'anonymous'
    const source = context.createMediaElementSource(audio)
    source.connect(gainNode)
    gainNode.connect(analyser)
    gainNode.connect(context.destination)
    audio.play().then(() => {
      loaded = true
      musicBuffer = context.createBuffer(numberOfChannels, 1, sampleRate)
      if (playing) {
        play(musicBuffer)
      }
    }).catch(error => {
      console.error('Error playing audio:', error)
    })
    audio.addEventListener('ended', () => {
      console.log('Audio ended, playing next track')
      playNext()
    }, false)
  }
  let dataArray: Uint8Array<ArrayBuffer> | null = null

  const changeRelease = (id: string) => {
    console.log('Changing release to:', id)
    if (currentRelease !== null && currentRelease.id === id) {
      return // No change if the same release is selected
    }
    fetchReleaseById(id).then(release => {
      if (release) {
        console.log('Fetched release:', release)
        if (currentRelease == null || currentRelease.id !== release.id) {
          currentRelease = release
          currentTrackIndex = 0
          currentTrack = release.tracklist[0] || null
          stopTrack() // Stop any currently playing track
          setupTitleAndLink()
        }
      } else {
        console.error('Release not found:', id)
      }
    }).catch(error => {
      console.error('Error fetching release:', error)
    })
  }

  const releaseList = document.getElementById('release-list') as HTMLDivElement
  const select = releaseList.querySelector('select') as HTMLSelectElement
  select.addEventListener('change', (event) => {
    const selectedId = (event.target as HTMLSelectElement).value
    if (selectedId) {
      changeRelease(selectedId)
    }
  })
  map.on('load', () => {
    // fetch Otherman Records releases
    fetchAllReleases().then(releases => {
      releases.forEach((release: ListItem) => {
        const option = document.createElement('option')
        option.value = release.id
        option.textContent = `[${release.id}] ${release.title} / ${release.artist1} ${release.artist2 ? release.artist2 : ""}`
        select.appendChild(option)
      })
    })

    const maxHeight = 200
    const binWidth = maxHeight / bins
    
    // Divide the buildings into 16 bins based on their true height, using a layer filter.
    for (let i = 0; i < bins; i++) {
      map.addLayer({
        'id': '3d-buildings-' + i,
        'source': 'openmaptiles',
        'source-layer': 'building',
        'filter': [
          'all',
          ['>', 'render_height', i * binWidth],
          ['<=', 'render_height', (i + 1) * binWidth]
        ],
        'type': 'fill-extrusion',
        'paint': {
          'fill-extrusion-color': '#aaa',
          'fill-extrusion-height': 0,
          'fill-extrusion-opacity': 0.6
        }
      })
    }
    dataArray = new Uint8Array(bins) as Uint8Array<ArrayBuffer>

    // Divide the buildings into concentric rings around the map center for wave mode.
    for (let i = 0; i < waveRings; i++) {
      map.addLayer({
        'id': '3d-buildings-wave-' + i,
        'source': 'openmaptiles',
        'source-layer': 'building',
        'type': 'fill-extrusion',
        'layout': {
          'visibility': 'none'
        },
        'paint': {
          'fill-extrusion-color': '#aaa',
          'fill-extrusion-height': 0,
          'fill-extrusion-opacity': 0.6
        }
      })
    }
    updateWaveFilters()
  })

  const waveRings = 24
  const waveRingWidth = 80 // meters
  const waveDelayFrames = 3 // how many frames the wave takes to travel one ring
  const energyHistory = new Float32Array(waveRings * waveDelayFrames)
  let energyHistoryIndex = 0

  // Rebuild ring filters so the wave spreads out from the current map center.
  const updateWaveFilters = () => {
    const { lng, lat } = map.getCenter()
    const center = { type: 'Point', coordinates: [lng, lat] }
    for (let i = 0; i < waveRings; i++) {
      const filter: any[] = ['all', ['>=', ['distance', center], i * waveRingWidth]]
      if (i < waveRings - 1) {
        filter.push(['<', ['distance', center], (i + 1) * waveRingWidth])
      }
      map.setFilter('3d-buildings-wave-' + i, filter as any)
    }
  }

  map.on('moveend', () => {
    if (waveMode) {
      updateWaveFilters()
    }
  })

  const setWaveMode = (enabled: boolean) => {
    waveMode = enabled
    for (let i = 0; i < bins; i++) {
      map.setLayoutProperty('3d-buildings-' + i, 'visibility', enabled ? 'none' : 'visible')
    }
    for (let i = 0; i < waveRings; i++) {
      map.setLayoutProperty('3d-buildings-wave-' + i, 'visibility', enabled ? 'visible' : 'none')
    }
    if (enabled) {
      updateWaveFilters()
    }
  }

  const drawWave = (now: DOMHighResTimeStamp) => {
    // Use the low frequencies (beat) as the energy that travels outward.
    let energy = 0
    for (let i = 0; i < 4; i++) {
      energy += dataArray![i]
    }
    energy /= 4
    energyHistoryIndex = (energyHistoryIndex + 1) % energyHistory.length
    energyHistory[energyHistoryIndex] = energy

    for (let i = 0; i < waveRings; i++) {
      const index = (energyHistoryIndex - i * waveDelayFrames + energyHistory.length) % energyHistory.length
      const delayed = energyHistory[index]
      const ripple = Math.sin(now / 200 - i * 0.5) * (delayed / 255) * 30
      map.setPaintProperty(
        '3d-buildings-wave-' + i,
        'fill-extrusion-height',
        Math.max(0, 10 + delayed * 0.8 + ripple)
      )
    }
  }

  let requestId: number | null = null

  const draw = (now: DOMHighResTimeStamp) => {
    if (moving) {
      requestId = requestAnimationFrame(draw)
      return
    }
    if (!dataArray) {
      return
    }
    analyser.getByteFrequencyData(dataArray!)
    let avg = 0
    for (let i = 0; i < bins; i++) {
      avg += dataArray[i]
      if (!waveMode) {
        map.setPaintProperty(
          '3d-buildings-' + i,
          'fill-extrusion-height',
          10 + 4 * i + dataArray[i]
        )
      }
    }
    avg /= bins
    if (waveMode) {
      drawWave(now)
    }
    map.setBearing(now / 500)
    map.setLight({
      color:
        'hsl(' +
        ((now / 100) % 360) +
        ',' +
        Math.min(50 + avg / 4, 100) +
        '%,50%)',
        intensity: Math.min(1, (avg / 256) * 10)
    })

    requestId = requestAnimationFrame(draw)
  }


  const playButton = document.getElementById('play-button') as HTMLButtonElement
  const title = document.getElementById('current-track') as HTMLSpanElement
  const link = document.getElementById('current-link') as HTMLAnchorElement
  if (playButton) {
    playButton.addEventListener('click', () => {
      console.log('Play button clicked, playing:', playing)
      if (!playing) {
        playTrack()
      } else {
        stopTrack()
      }
    }, false)
  }

  const setupProxyUrl = (url: string) => {
    const urlObj = url.split("//")
    if (urlObj.length > 1) {
      return proxyURL + encodeURIComponent(urlObj[1])
    }
    return url
  }

  const setupTitleAndLink = () => {
    if (currentTrack) {
      currentTitle = `${currentTrack.title} / ${currentRelease?.artist1} ${currentRelease?.artist2 ? currentRelease.artist2 : ""}`
      currentLink = linkBase + currentRelease!.id
      title.textContent = currentTitle
      link.href = currentLink
      link.target = "_blank"
    } else {
      currentTitle = "No track selected, please select a release."
      currentLink = "#"
      title.textContent = currentTitle
      link.href = currentLink
      link.target = ""
    }
  }

  const playTrack = () => {
    if (currentTrack) {
      currentUrl = setupProxyUrl(currentTrack.url)
      if (!loaded) {
        loadSound(currentUrl)
      } else {
        playSilence()
        if (musicBuffer) {
          play(musicBuffer)
        }
      }
      requestId = requestAnimationFrame(draw)
      playButton.innerHTML = '<i class="bi bi-stop-fill"></i>'
      playing = true
    } else {
      console.log('Play button clicked, stopping:', currentTrack)
    }
  }

  const stopTrack = () => {
    if (loaded) {
      !bufferSource || bufferSource.stop()
      bufferSource = null
      loaded = false
    }
    if (audio) {
      audio.pause()
      audio.currentTime = 0
      audio = null
    }
    if (requestId) {
      cancelAnimationFrame(requestId)
      requestId = null
    }
    playButton.innerHTML = '<i class="bi bi-play-fill"></i>'
    playing = false
  }

  const playNext = () => {
    if (currentRelease) {
      currentTrackIndex = (currentTrackIndex + 1) % currentRelease.tracklist.length
      currentTrack = currentRelease.tracklist[currentTrackIndex]
      setupTitleAndLink()
      if (playing) {
        stopTrack()
        playTrack()
      }
    }
  }

  const playPrevious = () => {
    if (currentRelease) {
      currentTrackIndex = (currentTrackIndex - 1 + currentRelease.tracklist.length) % currentRelease.tracklist.length
      currentTrack = currentRelease.tracklist[currentTrackIndex]
      setupTitleAndLink()
      if (playing) {
        stopTrack()
        playTrack()
      }
    }
  }

  const nextButton = document.getElementById('next-button') as HTMLButtonElement
  if (nextButton) {
    nextButton.addEventListener('click', () => {
      console.log('Next button clicked')
      playNext()
    })
  }

  const previousButton = document.getElementById('prev-button') as HTMLButtonElement
  if (previousButton) {
    previousButton.addEventListener('click', () => {
      console.log('Previous button clicked')
      playPrevious()
    })
  }

  const waveButton = document.getElementById('wave-button') as HTMLButtonElement
  if (waveButton) {
    waveButton.addEventListener('click', () => {
      setWaveMode(!waveMode)
      waveButton.classList.toggle('active', waveMode)
    })
  }

  const volumeButton = document.getElementById('volume-button') as HTMLButtonElement
  if (volumeButton) {
    volumeButton.addEventListener('click', () => {
      const existing = document.getElementById('volume-control')
      if (existing) {
        existing.remove()
        return
      }
      const popup = document.createElement('div')
      popup.id = 'volume-control'
      popup.className = 'volume-control-popup'

      const range = document.createElement('input')
      range.type = 'range'
      range.min = '0'
      range.max = '1'
      range.step = '0.01'
      range.value = gainNode.gain.value.toString()
      range.addEventListener('input', () => {
        gainNode.gain.value = parseFloat(range.value)
      })
      popup.appendChild(range)
      document.body.appendChild(popup)

      const rect = volumeButton.getBoundingClientRect()
      popup.style.left = `${rect.right}px`
      popup.style.top = `${rect.top - 120 - 10}px`
    })
  }

  // Move to a location, either with a VFX transition picked at random or with a
  // normal flyTo. The building animation is paused meanwhile; the VFX transition
  // needs this because it starts once the map becomes idle.
  let vfxJump = true
  let moveId = 0
  const moveTo = async (longitude: number, latitude: number) => {
    const id = ++moveId
    const camera = {
      center: [longitude, latitude] as [number, number],
      zoom: 16,
      pitch: 70,
      bearing: 0,
    }
    moving = true
    try {
      if (vfxJump) {
        const transition = jumpTransitions[Math.floor(Math.random() * jumpTransitions.length)]
        await map.vfxJumpTo(camera, { transition })
      } else {
        // End any running move first, so that the next moveend is ours.
        vfxJumpControl.cancel()
        map.stop()
        const moveEnd = map.once('moveend')
        map.flyTo({
          ...camera,
          speed: 1.2,
          curve: 1.42,
          easing(t) {
            return t
          },
          essential: true // this animation is considered essential with respect to prefers-reduced-motion
        })
        await moveEnd
      }
    } catch (error) {
      console.error('Error moving to location:', error)
    } finally {
      // A newer move interrupts this one and takes over the flag.
      if (id === moveId) {
        moving = false
      }
    }
  }

  const vfxJumpButton = document.getElementById('vfx-jump-button') as HTMLButtonElement
  const flyToLabel = document.getElementById('fly-to-label') as HTMLSpanElement
  if (vfxJumpButton) {
    vfxJumpButton.addEventListener('click', () => {
      vfxJump = !vfxJump
      vfxJumpButton.classList.toggle('active', vfxJump)
      vfxJumpButton.setAttribute('aria-pressed', String(vfxJump))
      flyToLabel.textContent = vfxJump ? 'Jump To' : 'Fly To'
    })
  }

  const moveToLink = (link: Element) => {
    const longitude = parseFloat(link.getAttribute('data-longitude') || '0')
    const latitude = parseFloat(link.getAttribute('data-latitude') || '0')
    moveTo(longitude, latitude)
  }

  const flyToLinks = document.querySelectorAll('#flyTo a')
  flyToLinks.forEach(link => {
    link.addEventListener('click', () => moveToLink(link))
  })

  // const moveToRandomLocation = () => {
  //   moveToLink(flyToLinks[Math.floor(Math.random() * flyToLinks.length)])
  // }

  const locateButton = document.getElementById('locate-button') as HTMLButtonElement
  if (locateButton) {
    locateButton.addEventListener('click', () => {
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition((position) => {
          const { latitude, longitude } = position.coords
          moveTo(longitude, latitude)
        }, (error) => {
          console.error('Error getting location:', error)
        })
      } else {
        console.error('Geolocation is not supported by this browser.')
      }
    })
  }

  const vjModeButton = document.getElementById('turn-on-vj-mode') as HTMLAnchorElement
  if (vjModeButton) {
    vjModeButton.addEventListener('click', async (event) => {
      event.preventDefault()
      if (vjMode) {
        console.log('VJ Mode is already on')
        return
      }
      try {
        await turnOnVJMode()
        hideAllButtonNavbar()
        adjustMapForNavbar()
        map.removeControl
      } catch (error) {
        console.error('Error turning on VJ Mode:', error)
      }
    })
    if (navigator.mediaDevices.getUserMedia === undefined) {
      vjModeButton.style.display = 'none' // Hide button if getUserMedia is not supported
    }
  }

  const hideAllButtonNavbar = () => {
    const navbar = document.querySelector('.navbar') as HTMLDivElement
    if (navbar) {
      navbar.style.display = 'none'
    }
    const buttons = document.querySelectorAll('.btn')
    buttons.forEach(button => {
      (button as HTMLButtonElement).style.display = 'none'
    })
  }

  // Update the title and link
  setupTitleAndLink()
})

// tweek nav bar height for mobile
const adjustMapForNavbar = () => {
  const navbar = document.querySelector('.navbar') as HTMLDivElement
  const map = document.getElementById('map') as HTMLDivElement
  if (navbar && map) {
    const navbarHeight = navbar.offsetHeight
    const viewportHeight = window.innerHeight
    map.style.height = `${viewportHeight - navbarHeight}px`
  }
}

window.addEventListener('resize', adjustMapForNavbar)
window.addEventListener('orientationchange', adjustMapForNavbar)
document.addEventListener('DOMContentLoaded', adjustMapForNavbar)
