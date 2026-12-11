import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Eye, EyeOff, Minus, Network, Pencil, Plus, Trash2, X } from 'lucide-react'
import type {
  CampaignRelationshipBorder,
  CampaignRelationshipData,
  CampaignRelationshipEdge,
  CampaignRelationshipLineStyle,
  CampaignRelationshipPoint,
  NPCFactionGroup,
} from './Campaign'
import { blankCampaignRelationships } from './Campaign'
import { displayName, type CharacterSheetRecord } from './CharacterSheetDatabase'
import { computeEssenceStats, spiritWeaponLabel } from './essence/EssenceSystem'
import type Person from './Person'

type RelationshipEntity = {
  id: string
  kind: 'Player' | 'NPC'
  name: string
  subtitle: string
  factions: string[]
  tags: string[]
  record?: CharacterSheetRecord
  npc?: Person
  portrait?: string
}

type DragState = { id: string; startX: number; startY: number; moved: boolean }
type PanDragState = { startX: number; startY: number; origin: { x: number; y: number }; moved: boolean }

type Props = {
  campaignName: string
  characters: CharacterSheetRecord[]
  factions: NPCFactionGroup[]
  relationships?: CampaignRelationshipData
  onChange: (relationships: CampaignRelationshipData) => void
  onOpenPlayerSheet: (characterId: string) => void
  onOpenNpc: (npc: Person) => void
}

const slug = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const normalizeName = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const namesMatch = (left: string, right: string) => {
  const a = normalizeName(left)
  const b = normalizeName(right)
  return a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)))
}
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const uniqueId = (prefix: string) => `${prefix}-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`
const isDeceased = (entity: RelationshipEntity) => entity.tags.some((tag) => tag.trim().toLowerCase() === 'deceased')
const MAX_BACKGROUND_IMAGE_DATA_LENGTH = 900_000

function compactBackgroundImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) return Promise.reject(new Error('Choose an image file.'))
  if (file.size > 16 * 1024 * 1024) return Promise.reject(new Error('Choose an image smaller than 16 MB.'))

  return new Promise((resolve, reject) => {
    const source = URL.createObjectURL(file)
    const image = new Image()
    image.onerror = () => {
      URL.revokeObjectURL(source)
      reject(new Error('The selected image could not be opened.'))
    }
    image.onload = () => {
      URL.revokeObjectURL(source)
      if (!image.naturalWidth || !image.naturalHeight) {
        reject(new Error('The selected image has no usable dimensions.'))
        return
      }

      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')
      if (!context) {
        reject(new Error('Unable to prepare this image in the browser.'))
        return
      }

      let scale = Math.min(1, 1600 / image.naturalWidth, 1600 / image.naturalHeight)
      try {
        for (let attempt = 0; attempt < 7; attempt += 1) {
          canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
          canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
          context.drawImage(image, 0, 0, canvas.width, canvas.height)
          const dataUrl = canvas.toDataURL('image/webp', Math.max(0.46, 0.82 - attempt * 0.08))
          if (dataUrl.length <= MAX_BACKGROUND_IMAGE_DATA_LENGTH) {
            resolve(dataUrl)
            return
          }
          scale *= 0.75
        }
        reject(new Error('This image is too large to save as a campaign background. Choose a smaller image.'))
      } catch (error) {
        reject(error instanceof Error ? error : new Error('Unable to prepare this image in the browser.'))
      }
    }
    image.src = source
  })
}

function entitiesFor(characters: CharacterSheetRecord[], factions: NPCFactionGroup[]): RelationshipEntity[] {
  const players = characters
    .filter((record) => !record.Tags.includes('NPC'))
    .map((record) => ({
      id: `player:${record.Id}`,
      kind: 'Player' as const,
      name: displayName(record),
      subtitle: record.Essence ? `${record.Essence.Race} · ${spiritWeaponLabel(record.Essence)}` : `Level ${record.Level} · ${record.PlayerClass.Name}`,
      factions: factions.filter((group) => group.PlayerNames.some((name) => namesMatch(name, displayName(record)) || namesMatch(name, record.Name))).map((group) => group.Faction),
      tags: record.Tags,
      record,
      portrait: record.Portrait?.DataUrl,
    }))

  const npcByName = new Map<string, RelationshipEntity>()
  factions.forEach((group) => group.NPCs.forEach((npc) => {
    const id = `npc:${slug(npc.Name)}`
    const existing = npcByName.get(id)
    if (existing) {
      existing.factions = [...new Set([...existing.factions, group.Faction])]
      existing.tags = [...new Set([...existing.tags, ...npc.Tags])]
    }
    else npcByName.set(id, {
      id,
      kind: 'NPC',
      name: npc.Name,
      subtitle: `Level ${npc.Level} · ${npc.PlayerClass.Name}`,
      factions: [group.Faction],
      tags: npc.Tags,
      npc,
    })
  }))

  return [...players, ...npcByName.values()]
}

const relationshipColumns = (count: number) => Math.min(typeof window !== 'undefined' && window.innerWidth <= 620 ? 2 : 4, Math.ceil(Math.sqrt(count)))

function arrangedPositions(entities: RelationshipEntity[]) {
  const positions = new Map<string, { x: number; y: number }>()
  if (entities.length <= 8) {
    entities.forEach((entity, index) => {
      const angle = -Math.PI / 2 + (index / Math.max(entities.length, 1)) * Math.PI * 2
      positions.set(entity.id, { x: 50 + Math.cos(angle) * 35, y: 50 + Math.sin(angle) * 32 })
    })
    return positions
  }

  const columns = relationshipColumns(entities.length)
  const rows = Math.ceil(entities.length / columns)
  entities.forEach((entity, index) => {
    const column = index % columns
    const row = Math.floor(index / columns)
    positions.set(entity.id, {
      x: columns === 1 ? 50 : 12 + (column / (columns - 1)) * 76,
      y: rows === 1 ? 50 : 8 + (row / (rows - 1)) * 84,
    })
  })
  return positions
}

function minimizedRelationshipPositions(
  entities: RelationshipEntity[],
  edges: CampaignRelationshipEdge[],
  initial: Map<string, { x: number; y: number }>,
  width: number,
  height: number,
) {
  const canvasWidth = Math.max(width, 1)
  const canvasHeight = Math.max(height, 1)
  const entityIndex = new Map(entities.map((entity, index) => [entity.id, index]))
  const npcEntities = entities.filter((entity) => entity.kind === 'NPC' && !isDeceased(entity))
  const npcIndex = new Map(npcEntities.map((entity, index) => [entity.id, index]))
  const movableIds = new Set(npcEntities.map((entity) => entity.id))
  const minimumDimension = Math.min(canvasWidth, canvasHeight)
  const points = new Map(entities.map((entity) => {
    if (entity.kind === 'NPC' && !isDeceased(entity)) {
      const index = npcIndex.get(entity.id)!
      const angle = -Math.PI / 2 + index * 2.399963229728653
      const radius = minimumDimension * (0.12 + 0.22 * Math.sqrt((index + 1) / (npcEntities.length + 1)))
      return [entity.id, {
        x: clamp(canvasWidth / 2 + Math.cos(angle) * radius, canvasWidth * 0.09, canvasWidth * 0.91),
        y: clamp(canvasHeight / 2 + Math.sin(angle) * radius, canvasHeight * 0.11, canvasHeight * 0.88),
      }]
    }
    const position = initial.get(entity.id) ?? { x: 50, y: 50 }
    return [entity.id, { x: (position.x / 100) * canvasWidth, y: (position.y / 100) * canvasHeight }]
  }))
  const connectedEdges = edges.filter((edge) => points.has(edge.From) && points.has(edge.To))
  const minimumSpacing = 128
  const spacingStrength = 0.35
  const deceasedCount = entities.filter(isDeceased).length
  const deceasedColumns = Math.max(1, Math.min(4, Math.floor((canvasWidth * 0.72) / 140) + 1))
  const deceasedRows = Math.ceil(deceasedCount / deceasedColumns)
  const deceasedZoneHeight = deceasedCount > 0 ? 32 + deceasedRows * 110 : 0
  const maxY = deceasedCount > 0 ? Math.max(0.11, (canvasHeight - deceasedZoneHeight - 55) / canvasHeight) : 0.88

  for (let iteration = 0; iteration < 240; iteration += 1) {
    const gradients = new Map([...movableIds].map((id) => [id, { x: 0, y: 0 }]))

    connectedEdges.forEach((edge) => {
      const from = points.get(edge.From)!
      const to = points.get(edge.To)!
      const dx = from.x - to.x
      const dy = from.y - to.y
      const distance = Math.max(Math.hypot(dx, dy), 0.001)
      const gradientX = dx / distance
      const gradientY = dy / distance
      const fromGradient = gradients.get(edge.From)
      const toGradient = gradients.get(edge.To)
      if (fromGradient) {
        fromGradient.x += gradientX
        fromGradient.y += gradientY
      }
      if (toGradient) {
        toGradient.x -= gradientX
        toGradient.y -= gradientY
      }
    })

    entities.forEach((left, leftIndex) => entities.slice(leftIndex + 1).forEach((right) => {
      const leftGradient = gradients.get(left.id)
      const rightGradient = gradients.get(right.id)
      if (!leftGradient && !rightGradient) return

      const leftPoint = points.get(left.id)!
      const rightPoint = points.get(right.id)!
      const dx = leftPoint.x - rightPoint.x
      const dy = leftPoint.y - rightPoint.y
      const rawDistance = Math.hypot(dx, dy)
      if (rawDistance >= minimumSpacing) return

      const rightIndex = entityIndex.get(right.id)!
      const angle = (leftIndex + rightIndex + 1) * 2.399963229728653
      const distance = Math.max(rawDistance, 0.001)
      const directionX = rawDistance > 0 ? dx / distance : Math.cos(angle)
      const directionY = rawDistance > 0 ? dy / distance : Math.sin(angle)
      const push = spacingStrength * (minimumSpacing - rawDistance)
      if (leftGradient) {
        leftGradient.x -= directionX * push
        leftGradient.y -= directionY * push
      }
      if (rightGradient) {
        rightGradient.x += directionX * push
        rightGradient.y += directionY * push
      }
    }))

    gradients.forEach((gradient, id) => {
      const point = points.get(id)!
      point.x = clamp(point.x - gradient.x * 0.6, canvasWidth * 0.09, canvasWidth * 0.91)
      point.y = clamp(point.y - gradient.y * 0.6, canvasHeight * 0.11, canvasHeight * maxY)
    })
  }

  return new Map(entities.map((entity) => {
    const point = points.get(entity.id)!
    return [entity.id, { x: (point.x / canvasWidth) * 100, y: (point.y / canvasHeight) * 100 }]
  }))
}

function initialPositions(entities: RelationshipEntity[], saved: CampaignRelationshipData) {
  const positions = arrangedPositions(entities)
  if (typeof window === 'undefined' || window.innerWidth > 620) {
    saved.Nodes.forEach((node) => {
      if (positions.has(node.Id)) positions.set(node.Id, { x: node.X, y: node.Y })
    })
  }
  return positions
}

export default function RelationshipsPanel({ campaignName, characters, factions, relationships: suppliedRelationships, onChange, onOpenPlayerSheet, onOpenNpc }: Props) {
  const relationships = suppliedRelationships ?? blankCampaignRelationships()
  const canvasRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const panDragRef = useRef<PanDragState | null>(null)
  const draftBorderRef = useRef<CampaignRelationshipPoint[]>([])
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 })
  const suppressClickRef = useRef(false)
  const entities = useMemo(() => entitiesFor(characters, factions), [characters, factions])
  const entityById = useMemo(() => new Map(entities.map((entity) => [entity.id, entity])), [entities])
  const hiddenIds = new Set(relationships.HiddenIds ?? [])
  const hiddenEntities = entities.filter((entity) => hiddenIds.has(entity.id))
  const visibleEntities = entities.filter((entity) => !hiddenIds.has(entity.id))
  const deceasedEntities = visibleEntities.filter(isDeceased)
  const fieldEntities = visibleEntities.filter((entity) => !isDeceased(entity))
  const layoutRows = Math.max(1, Math.ceil(fieldEntities.length / Math.max(relationshipColumns(fieldEntities.length), 1)))
  const [mode, setMode] = useState<'inspect' | 'link'>('inspect')
  const [selectedTypeId, setSelectedTypeId] = useState(relationships.Types[0]?.Id ?? '')
  const [linkFrom, setLinkFrom] = useState<string | null>(null)
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [selectedBorderId, setSelectedBorderId] = useState<string | null>(null)
  const [selectedEntity, setSelectedEntity] = useState<RelationshipEntity | null>(null)
  const [addingType, setAddingType] = useState(false)
  const [newTypeLabel, setNewTypeLabel] = useState('')
  const [newTypeColor, setNewTypeColor] = useState('#d7a55b')
  const [newTypeStyle, setNewTypeStyle] = useState<CampaignRelationshipLineStyle>('solid')
  const [previewPositions, setPreviewPositions] = useState<Map<string, { x: number; y: number }>>(new Map())
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [isPanning, setIsPanning] = useState(false)
  const [drawingBorders, setDrawingBorders] = useState(false)
  const [draftBorder, setDraftBorder] = useState<CampaignRelationshipPoint[]>([])
  const [backgroundUrl, setBackgroundUrl] = useState('')
  const [backgroundError, setBackgroundError] = useState('')
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const observer = new ResizeObserver(() => {
      const size = { width: canvas.clientWidth, height: canvas.clientHeight }
      setCanvasSize((current) => current.width === size.width && current.height === size.height ? current : size)
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const image = relationships.BackgroundImage ?? ''
    setBackgroundUrl(/^https?:\/\//i.test(image) ? image : '')
    setBackgroundError('')
  }, [campaignName, relationships.BackgroundImage])
  useEffect(() => {
    setSelectedNodeId(null)
    setSelectedBorderId(null)
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [campaignName])
  const positions = useMemo(() => initialPositions(entities, relationships), [entities, relationships])
  const nodeById = new Map(relationships.Nodes.map((node) => [node.Id, node]))
  const layoutWidth = canvasSize.width || (typeof window !== 'undefined' && window.innerWidth <= 620 ? 360 : 900)
  const deadMargin = Math.min(18, (60 / layoutWidth) * 100)
  const deceasedColumns = Math.max(1, Math.min(4, Math.floor((layoutWidth * 0.72) / 140) + 1))
  const deceasedRows = Math.ceil(deceasedEntities.length / deceasedColumns)
  const deceasedZoneHeight = deceasedEntities.length > 0 ? 32 + deceasedRows * 110 : 0
  const defaultCanvasHeight = typeof window === 'undefined' ? 560 : window.innerWidth <= 620 ? 440 : window.innerWidth <= 900 ? 500 : 560
  const minimumCanvasHeight = Math.max(defaultCanvasHeight, layoutRows * 126 + 40, deceasedZoneHeight + 360)
  const canvasHeight = Math.max(minimumCanvasHeight, canvasSize.height || minimumCanvasHeight)
  const maxAliveY = deceasedEntities.length > 0 ? Math.max(11, ((canvasHeight - deceasedZoneHeight - 55) / canvasHeight) * 100) : 88
  const deceasedPositions = new Map(deceasedEntities.map((entity, index) => {
    const row = Math.floor(index / deceasedColumns)
    const column = index % deceasedColumns
    const rowCount = Math.min(deceasedColumns, deceasedEntities.length - row * deceasedColumns)
    const x = rowCount === 1 ? 50 : deadMargin + (column / (rowCount - 1)) * (100 - deadMargin * 2)
    const y = ((canvasHeight - 56 - row * 108) / canvasHeight) * 100
    return [entity.id, { x, y }]
  }))
  const currentPosition = (id: string) => {
    const deceasedPosition = deceasedPositions.get(id)
    if (deceasedPosition) return deceasedPosition
    const position = previewPositions.get(id) ?? positions.get(id) ?? { x: 50, y: 50 }
    return deceasedEntities.length > 0 && entityById.has(id) ? { ...position, y: Math.min(position.y, maxAliveY) } : position
  }
  const types = relationships.Types.length > 0 ? relationships.Types : blankCampaignRelationships().Types
  const selectedType = types.find((type) => type.Id === selectedTypeId) ?? types[0]
  const selectedBorder = (relationships.Borders ?? []).find((border) => border.Id === selectedBorderId) ?? null
  const edges = relationships.Edges.filter((edge) => entityById.has(edge.From) && entityById.has(edge.To))
  const visibleIds = new Set(visibleEntities.map((entity) => entity.id))
  const visibleEdges = edges.filter((edge) => visibleIds.has(edge.From) && visibleIds.has(edge.To))
  const selectedEdge = visibleEdges.find((edge) => edge.Id === selectedEdgeId) ?? null

  const save = (next: CampaignRelationshipData) => {
    const supplied = new Map(next.Nodes.map((node) => [node.Id, node]))
    const cleanNodes = entities.map((entity) => {
      const saved = supplied.get(entity.id)
      const position = saved ? { x: saved.X, y: saved.Y } : previewPositions.get(entity.id) ?? positions.get(entity.id) ?? { x: 50, y: 50 }
      const scale = clamp(saved?.Scale ?? nodeById.get(entity.id)?.Scale ?? 1, 0.5, 2)
      return { Id: entity.id, X: position.x, Y: position.y, Scale: scale }
    })
    const validIds = new Set(entities.map((entity) => entity.id))
    onChange({
      ...next,
      Nodes: cleanNodes,
      HiddenIds: next.HiddenIds ?? [],
      Edges: next.Edges.filter((edge) => validIds.has(edge.From) && validIds.has(edge.To) && next.Types.some((type) => type.Id === edge.TypeId)),
    })
  }

  const mapPointFromPointer = (clientX: number, clientY: number): CampaignRelationshipPoint => {
    const bounds = canvasRef.current?.getBoundingClientRect()
    if (!bounds) return { X: 50, Y: 50 }
    return {
      X: clamp(50 + ((clientX - bounds.left - bounds.width / 2 - pan.x) / zoom / bounds.width) * 100, 1, 99),
      Y: clamp(50 + ((clientY - bounds.top - bounds.height / 2 - pan.y) / zoom / bounds.height) * 100, 1, 99),
    }
  }

  const pointFromPointer = (clientX: number, clientY: number) => {
    const point = mapPointFromPointer(clientX, clientY)
    return { x: point.X, y: clamp(point.Y, 11, maxAliveY) }
  }

  const clampPan = (next: { x: number; y: number }, scale = zoom) => {
    const bounds = canvasRef.current?.getBoundingClientRect()
    if (!bounds) return next
    const maxX = Math.max(120, bounds.width * (0.25 + Math.max(scale - 1, 0) / 2))
    const maxY = Math.max(120, bounds.height * (0.25 + Math.max(scale - 1, 0) / 2))
    return { x: clamp(next.x, -maxX, maxX), y: clamp(next.y, -maxY, maxY) }
  }

  const updateZoom = (nextZoom: number, clientX?: number, clientY?: number) => {
    const next = clamp(nextZoom, 0.5, 1.8)
    if (next === zoom) return
    const bounds = canvasRef.current?.getBoundingClientRect()
    if (bounds) {
      const factor = next / zoom
      const anchorX = clientX === undefined ? 0 : clientX - bounds.left - bounds.width / 2
      const anchorY = clientY === undefined ? 0 : clientY - bounds.top - bounds.height / 2
      setPan((current) => clampPan({
        x: anchorX + (current.x - anchorX) * factor,
        y: anchorY + (current.y - anchorY) * factor,
      }, next))
    }
    setZoom(next)
  }

  const updateTokenScale = (id: string, deltaY: number) => {
    const nextScale = clamp((nodeById.get(id)?.Scale ?? 1) * Math.exp(-deltaY * 0.001), 0.5, 2)
    if (nextScale === (nodeById.get(id)?.Scale ?? 1)) return
    const nodes = entities.map((entity) => {
      const saved = nodeById.get(entity.id)
      const position = saved ? { x: saved.X, y: saved.Y } : positions.get(entity.id) ?? { x: 50, y: 50 }
      return { Id: entity.id, X: position.x, Y: position.y, Scale: entity.id === id ? nextScale : saved?.Scale ?? 1 }
    })
    save({ ...relationships, Nodes: nodes })
  }

  const handleCanvasPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const target = event.target instanceof Element ? event.target : null
    if (drawingBorders && !target?.closest('.relationship-node-shell, .relationship-lines g')) {
      draftBorderRef.current = [mapPointFromPointer(event.clientX, event.clientY)]
      setDraftBorder(draftBorderRef.current)
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }
    if (target?.closest('.relationship-node-shell, .relationship-lines g')) return
    panDragRef.current = { startX: event.clientX, startY: event.clientY, origin: pan, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handleCanvasPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (draftBorderRef.current.length > 0) {
      const bounds = canvasRef.current?.getBoundingClientRect()
      const point = mapPointFromPointer(event.clientX, event.clientY)
      const last = draftBorderRef.current[draftBorderRef.current.length - 1]
      if (bounds && Math.hypot((point.X - last.X) * bounds.width * zoom / 100, (point.Y - last.Y) * bounds.height * zoom / 100) >= 4) {
        draftBorderRef.current = [...draftBorderRef.current, point]
        setDraftBorder(draftBorderRef.current)
      }
      return
    }
    const drag = panDragRef.current
    if (!drag) return
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4) drag.moved = true
    if (drag.moved) {
      setIsPanning(true)
      setPan(clampPan({ x: drag.origin.x + event.clientX - drag.startX, y: drag.origin.y + event.clientY - drag.startY }))
    }
  }

  const handleCanvasPointerUp = () => {
    if (draftBorderRef.current.length > 1) {
      const border: CampaignRelationshipBorder = { Id: uniqueId('border'), Points: draftBorderRef.current }
      save({ ...relationships, Borders: [...(relationships.Borders ?? []), border] })
      setSelectedBorderId(border.Id)
    }
    draftBorderRef.current = []
    setDraftBorder([])
    panDragRef.current = null
    setIsPanning(false)
  }

  const handleCanvasPointerCancel = () => {
    draftBorderRef.current = []
    setDraftBorder([])
    panDragRef.current = null
    setIsPanning(false)
  }

  const handleCanvasWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (event.shiftKey && selectedNodeId) {
      event.preventDefault()
      updateTokenScale(selectedNodeId, event.deltaY)
      return
    }
    if (event.target instanceof Element && event.target.closest('.relationship-node-shell, .relationship-lines g')) return
    event.preventDefault()
    updateZoom(zoom * Math.exp(-event.deltaY * 0.001), event.clientX, event.clientY)
  }

  const removeBorder = (id: string) => {
    save({ ...relationships, Borders: (relationships.Borders ?? []).filter((border) => border.Id !== id) })
    if (selectedBorderId === id) setSelectedBorderId(null)
  }

  const clearBorders = () => {
    save({ ...relationships, Borders: [] })
    setSelectedBorderId(null)
  }

  const applyBackgroundUrl = () => {
    let url: URL
    try {
      url = new URL(backgroundUrl.trim())
    } catch {
      setBackgroundError('Enter a valid image URL.')
      return
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      setBackgroundError('Image URLs must use HTTP or HTTPS.')
      return
    }
    save({ ...relationships, BackgroundImage: url.href })
    setBackgroundUrl(url.href)
    setBackgroundError('')
  }

  const handleBackgroundFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    try {
      const image = await compactBackgroundImage(file)
      save({ ...relationships, BackgroundImage: image })
      setBackgroundUrl('')
      setBackgroundError('')
    } catch (error) {
      setBackgroundError(error instanceof Error ? error.message : 'Unable to prepare the selected image.')
    }
  }

  const clearBackground = () => {
    save({ ...relationships, BackgroundImage: undefined })
    setBackgroundUrl('')
    setBackgroundError('')
  }

  const setEntityHidden = (id: string, hidden: boolean) => {
    const nextHiddenIds = new Set(relationships.HiddenIds ?? [])
    if (hidden) nextHiddenIds.add(id)
    else nextHiddenIds.delete(id)
    save({ ...relationships, HiddenIds: [...nextHiddenIds] })
    if (hidden) {
      if (linkFrom === id) setLinkFrom(null)
      if (selectedEdge && (selectedEdge.From === id || selectedEdge.To === id)) setSelectedEdgeId(null)
      if (selectedNodeId === id) setSelectedNodeId(null)
    }
  }

  const handleNodeClick = (entity: RelationshipEntity) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }
    setSelectedEdgeId(null)
    if (mode === 'inspect') {
      setSelectedNodeId(entity.id)
      setSelectedEntity(entity)
      return
    }
    if (!linkFrom) {
      setLinkFrom(entity.id)
      return
    }
    if (linkFrom === entity.id) {
      setLinkFrom(null)
      return
    }
    const existing = visibleEdges.find((edge) => (edge.From === linkFrom && edge.To === entity.id) || (edge.From === entity.id && edge.To === linkFrom))
    if (existing) {
      setSelectedEdgeId(existing.Id)
    } else {
      const edge: CampaignRelationshipEdge = { Id: uniqueId('relationship'), From: linkFrom, To: entity.id, TypeId: selectedType.Id }
      save({ ...relationships, Edges: [...relationships.Edges, edge] })
      setSelectedEdgeId(edge.Id)
    }
    setLinkFrom(null)
  }

  const handlePointerDown = (event: React.PointerEvent, id: string) => {
    if (mode !== 'inspect' || event.button !== 0) return
    dragRef.current = { id, startX: event.clientX, startY: event.clientY, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handlePointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag) return
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4) drag.moved = true
    if (!drag.moved) return
    setPreviewPositions((current) => new Map(current).set(drag.id, pointFromPointer(event.clientX, event.clientY)))
  }

  const handlePointerUp = (event: React.PointerEvent) => {
    const drag = dragRef.current
    dragRef.current = null
    if (!drag?.moved) return
    const position = pointFromPointer(event.clientX, event.clientY)
    suppressClickRef.current = true
    const nextNodes = entities.map((entity) => {
      const existing = hiddenIds.has(entity.id) ? positions.get(entity.id) ?? { x: 50, y: 50 } : currentPosition(entity.id)
      const target = entity.id === drag.id ? position : existing
      return { Id: entity.id, X: target.x, Y: target.y }
    })
    save({ ...relationships, Nodes: nextNodes })
    setPreviewPositions(new Map())
  }

  const updateEdge = (patch: Partial<CampaignRelationshipEdge>) => {
    if (!selectedEdge) return
    save({ ...relationships, Edges: relationships.Edges.map((edge) => edge.Id === selectedEdge.Id ? { ...edge, ...patch } : edge) })
  }

  const removeEdge = () => {
    if (!selectedEdge) return
    save({ ...relationships, Edges: relationships.Edges.filter((edge) => edge.Id !== selectedEdge.Id) })
    setSelectedEdgeId(null)
  }

  const addType = () => {
    const label = newTypeLabel.trim()
    if (!label) return
    const type = { Id: uniqueId(slug(label) || 'relationship'), Label: label, Color: newTypeColor, Style: newTypeStyle }
    save({ ...relationships, Types: [...types, type] })
    setSelectedTypeId(type.Id)
    setNewTypeLabel('')
    setAddingType(false)
  }

  const renderNode = (entity: RelationshipEntity, deceased = false) => {
    const position = currentPosition(entity.id)
    const scale = clamp(nodeById.get(entity.id)?.Scale ?? 1, 0.5, 2)
    return <div
      className={`relationship-node-shell ${deceased ? 'deceased' : ''} ${selectedNodeId === entity.id ? 'selected-token' : ''}`}
      key={entity.id}
      style={{ left: `${position.x}%`, top: `${position.y}%`, transform: `translate(-50%, -50%) scale(${scale})` }}
    >
      <button
        type="button"
        className={`relationship-node ${entity.kind.toLowerCase()} ${linkFrom === entity.id ? 'link-source' : ''}`}
        onClick={() => handleNodeClick(entity)}
        onPointerDown={(event) => { if (!deceased) handlePointerDown(event, entity.id) }}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => { dragRef.current = null; setPreviewPositions(new Map()) }}
        onWheel={(event) => {
          if (event.shiftKey && selectedNodeId === entity.id) {
            event.preventDefault()
            event.stopPropagation()
            updateTokenScale(entity.id, event.deltaY)
          }
        }}
        aria-label={`${entity.kind}: ${entity.name}`}
        title={entity.name}
      >
        <span className="relationship-avatar">{entity.portrait ? <img src={entity.portrait} alt="" /> : entity.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('')}</span>
        <strong>{entity.name}</strong>
        <small>{entity.kind}</small>
      </button>
      <button
        type="button"
        className="relationship-hide-button"
        title={`Hide ${entity.name}`}
        aria-label={`Hide ${entity.name}`}
        onClick={(event) => { event.stopPropagation(); setEntityHidden(entity.id, true) }}
      ><EyeOff size={14} /></button>
    </div>
  }

  return <section className="relationships-page">
    <div className="campaign-page-heading">
      <div><p className="eyebrow">Campaign network</p><h3>Relationships</h3></div>
      <span>{visibleEntities.filter((entity) => entity.kind === 'Player').length} players · {visibleEntities.filter((entity) => entity.kind === 'NPC').length} NPCs · {visibleEdges.length} links</span>
    </div>

    <div className="relationship-toolbar">
      <div className="relationship-toolbar-tools">
        <div className="relationship-mode" aria-label="Relationship tool">
          <button type="button" className={mode === 'inspect' ? 'active' : ''} onClick={() => { setMode('inspect'); setLinkFrom(null) }}>Move / inspect</button>
          <button type="button" className={mode === 'link' ? 'active' : ''} onClick={() => { setMode('link'); setLinkFrom(null) }}><Network size={15} />Link characters</button>
          <button type="button" onClick={() => {
            const bounds = canvasRef.current?.getBoundingClientRect()
            const current = new Map(visibleEntities.map((entity) => [entity.id, currentPosition(entity.id)]))
            const arranged = minimizedRelationshipPositions(visibleEntities, visibleEdges, current, bounds?.width ?? 1, bounds?.height ?? 1)
            save({ ...relationships, Nodes: entities.map((entity) => {
              const position = arranged.get(entity.id) ?? positions.get(entity.id) ?? { x: 50, y: 50 }
              return { Id: entity.id, X: position.x, Y: position.y }
            }) })
            setPreviewPositions(new Map())
          }}>Auto Arrange</button>
          <button type="button" className={drawingBorders ? 'active' : ''} aria-pressed={drawingBorders} onClick={() => {
            draftBorderRef.current = []
            setDraftBorder([])
            setDrawingBorders((drawing) => !drawing)
          }}><Pencil size={14} />Draw border</button>
          <button type="button" disabled={!selectedBorder} onClick={() => { if (selectedBorder) removeBorder(selectedBorder.Id) }}>Delete border</button>
          <button type="button" disabled={!relationships.Borders?.length} onClick={clearBorders}>Clear borders</button>
        </div>
        <div className="relationship-zoom-controls" aria-label="Map zoom controls">
          <button type="button" title="Zoom out" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => updateZoom(zoom - 0.1)}><Minus size={15} /></button>
          <button type="button" className="relationship-zoom-reset" title="Reset zoom and position" aria-label="Reset zoom and position" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }) }}>{Math.round(zoom * 100)}%</button>
          <button type="button" title="Zoom in" aria-label="Zoom in" disabled={zoom >= 1.8} onClick={() => updateZoom(zoom + 0.1)}><Plus size={15} /></button>
        </div>
      </div>
      <p>{mode === 'link'
        ? linkFrom ? `Choose the other character for ${entityById.get(linkFrom)?.name}.` : `Choose the first character to connect with “${selectedType?.Label}”.`
        : drawingBorders ? 'Drag across the map to draw a border. Turn off Draw border to pan again.'
          : selectedNodeId ? 'Selected character: Shift-scroll over the map to resize its token.'
            : 'Drag characters to arrange the map, or drag the background to pan. Scroll over the map to zoom.'}</p>
    </div>

    <div className="relationship-layout">
      <aside className="relationship-legend" aria-label="Relationship palette">
        <header><div><p className="eyebrow">Autogenerated legend</p><h4>Relationship palette</h4></div><button type="button" className="icon-button" title="Add relationship type" aria-label="Add relationship type" onClick={() => setAddingType((open) => !open)}><Plus size={16} /></button></header>
        <div className="relationship-palette">
          {types.map((type) => <button
            type="button"
            className={type.Id === selectedType?.Id ? 'active' : ''}
            key={type.Id}
            onClick={() => setSelectedTypeId(type.Id)}
            aria-pressed={type.Id === selectedType?.Id}
          >
            <svg viewBox="0 0 52 12" aria-hidden="true"><line x1="1" y1="6" x2="51" y2="6" stroke={type.Color} strokeWidth="3" strokeDasharray={type.Style === 'dashed' ? '8 5' : type.Style === 'dotted' ? '2 5' : undefined} /></svg>
            <span>{type.Label}</span>
          </button>)}
        </div>
        <section className="relationship-background-tools" aria-label="Map background">
          <h4>Map background</h4>
          <label>Image URL<input type="url" value={backgroundUrl} onChange={(event) => setBackgroundUrl(event.currentTarget.value)} maxLength={2048} placeholder="https://image.example/map.jpg" /></label>
          <div className="relationship-background-actions">
            <button type="button" disabled={!backgroundUrl.trim()} onClick={applyBackgroundUrl}>Use URL</button>
            <label className="relationship-upload-image">Upload<input type="file" accept="image/*" onChange={handleBackgroundFileChange} /></label>
          </div>
          {relationships.BackgroundImage && <button type="button" className="relationship-remove-background" onClick={clearBackground}>Remove background</button>}
          {backgroundError && <p className="relationship-background-error" role="alert">{backgroundError}</p>}
        </section>
        {addingType && <div className="relationship-type-form">
          <label>Name<input value={newTypeLabel} onChange={(event) => setNewTypeLabel(event.currentTarget.value)} maxLength={32} /></label>
          <div><label>Colour<input type="color" value={newTypeColor} onChange={(event) => setNewTypeColor(event.currentTarget.value)} /></label><label>Line<select value={newTypeStyle} onChange={(event) => setNewTypeStyle(event.currentTarget.value as CampaignRelationshipLineStyle)}><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option><option value="double">Double</option></select></label></div>
          <button type="button" className="dm-primary-action" disabled={!newTypeLabel.trim()} onClick={addType}>Add to palette</button>
        </div>}
        <div className="relationship-key"><span className="relationship-key-player" />Player<span className="relationship-key-npc" />NPC</div>
      </aside>

      <div
        className={`relationship-canvas ${isPanning ? 'is-panning' : ''} ${drawingBorders ? 'is-drawing' : ''}`}
        ref={canvasRef}
        aria-label={`${campaignName} relationship map`}
        style={{ minHeight: `${minimumCanvasHeight}px` }}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerCancel}
        onWheel={handleCanvasWheel}
      >
        <div className="relationship-stage" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
          {relationships.BackgroundImage && <img
            className="relationship-map-background"
            src={relationships.BackgroundImage}
            alt=""
            draggable={false}
            referrerPolicy="no-referrer"
            onError={() => setBackgroundError('Unable to load the map background image.')}
          />}
          <div className="relationship-grid-overlay" aria-hidden="true" />
          {visibleEntities.length === 0 && <div className="relationship-empty"><Network size={28} /><strong>{hiddenEntities.length > 0 ? 'All characters are hidden' : 'No characters to map'}</strong><span>{hiddenEntities.length > 0 ? 'Restore a character from the Hidden Characters list.' : 'Add players or NPCs to this campaign first.'}</span></div>}
          {deceasedEntities.length > 0 && <div className="relationship-deceased-area" role="region" aria-label="Deceased characters" style={{ height: `${deceasedZoneHeight}px` }}><strong>Deceased</strong></div>}
          <svg className="relationship-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Relationship connections">
          {(relationships.Borders ?? []).map((border) => {
            const points = border.Points.map((point) => `${point.X},${point.Y}`).join(' ')
            return <g key={border.Id}>
              <polyline className="relationship-border-hit" points={points} onClick={(event) => { event.stopPropagation(); setSelectedBorderId(border.Id) }} />
              <polyline className={`relationship-border-line ${border.Id === selectedBorderId ? 'selected' : ''}`} points={points} />
            </g>
          })}
          {draftBorder.length > 1 && <polyline className="relationship-border-line draft" points={draftBorder.map((point) => `${point.X},${point.Y}`).join(' ')} />}
          {visibleEdges.map((edge) => {
            const from = currentPosition(edge.From)
            const to = currentPosition(edge.To)
            const type = types.find((item) => item.Id === edge.TypeId) ?? types[0]
            const dash = type.Style === 'dashed' ? '2.5 1.5' : type.Style === 'dotted' ? '0.6 1.5' : undefined
            return <g key={edge.Id} className={edge.Id === selectedEdgeId ? 'selected' : ''} onClick={(event) => { event.stopPropagation(); setSelectedEdgeId(edge.Id); setLinkFrom(null) }}>
              {type.Style === 'double' && <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={type.Color} strokeWidth="1.8" opacity="0.42" />}
              <line className="relationship-line-hit" x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
              <line className="relationship-line" x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={type.Color} strokeWidth={type.Style === 'double' ? '0.55' : '0.8'} strokeDasharray={dash} />
              {edge.Label && <text x={(from.x + to.x) / 2} y={(from.y + to.y) / 2 - 1.2}>{edge.Label}</text>}
            </g>
          })}
          </svg>
          {fieldEntities.map((entity) => renderNode(entity))}
          {deceasedEntities.map((entity) => renderNode(entity, true))}
        </div>
      </div>

      <aside className="relationship-hidden-characters" aria-label="Hidden Characters">
        <header><div><p className="eyebrow">Off the map</p><h4>Hidden Characters</h4></div><span>{hiddenEntities.length}</span></header>
        {hiddenEntities.length === 0
          ? <p className="relationship-hidden-empty">No hidden characters.</p>
          : <ul>{hiddenEntities.map((entity) => <li key={entity.id}>
            <div><strong>{entity.name}</strong><small>{isDeceased(entity) ? 'Deceased' : entity.kind}</small></div>
            <button type="button" title={`Restore ${entity.name}`} aria-label={`Restore ${entity.name}`} onClick={() => setEntityHidden(entity.id, false)}><Eye size={14} />Restore</button>
          </li>)}</ul>}
      </aside>
    </div>

    {selectedEdge && <section className="relationship-edge-editor" aria-label="Selected relationship">
      <div><strong>{entityById.get(selectedEdge.From)?.name}</strong><span>to</span><strong>{entityById.get(selectedEdge.To)?.name}</strong></div>
      <label>Relationship type<select value={selectedEdge.TypeId} onChange={(event) => updateEdge({ TypeId: event.currentTarget.value })}>{types.map((type) => <option key={type.Id} value={type.Id}>{type.Label}</option>)}</select></label>
      <label>Line note<input key={selectedEdge.Id} defaultValue={selectedEdge.Label ?? ''} maxLength={48} placeholder="Optional context" onBlur={(event) => updateEdge({ Label: event.currentTarget.value })} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} /></label>
      <button type="button" className="icon-button danger" title="Delete relationship" aria-label="Delete relationship" onClick={removeEdge}><Trash2 size={17} /></button>
    </section>}

    {selectedEntity && <EntitySummaryModal entity={selectedEntity} onClose={() => setSelectedEntity(null)} onScaleToken={(deltaY) => updateTokenScale(selectedEntity.id, deltaY)} onOpenSheet={() => {
      if (selectedEntity.record) onOpenPlayerSheet(selectedEntity.record.Id)
      else if (selectedEntity.npc) onOpenNpc(selectedEntity.npc)
      setSelectedEntity(null)
    }} />}
  </section>
}

function EntitySummaryModal({ entity, onClose, onScaleToken, onOpenSheet }: { entity: RelationshipEntity; onClose: () => void; onScaleToken: (deltaY: number) => void; onOpenSheet: () => void }) {
  const stats = entity.record?.Essence ? computeEssenceStats(entity.record.Essence) : null
  const attributes = entity.npc
    ? [entity.npc.Strength, entity.npc.Dexterity, entity.npc.Constitution, entity.npc.Mental, entity.npc.Social, entity.npc.Mana].map((attribute, index) => ({ name: ['Strength', 'Dexterity', 'Constitution', 'Mental', 'Social', 'Mana'][index], value: attribute.value }))
    : entity.record ? Object.entries(entity.record.Attributes).map(([name, attribute]) => ({ name, value: attribute.value })) : []

  return createPortal(<div className="dm-modal-backdrop dm-modal-backdrop-secondary" onClick={onClose} onWheel={(event) => {
    if (event.shiftKey) {
      event.preventDefault()
      onScaleToken(event.deltaY)
    }
  }}>
    <section className="dm-character-modal relationship-summary-modal" role="dialog" aria-modal="true" aria-labelledby="relationship-summary-title" onClick={(event) => event.stopPropagation()}>
      <header className="dm-modal-header">
        <div>
          <p className="eyebrow">{entity.kind}{entity.factions.length ? ` · ${entity.factions.join(' · ')}` : ''}</p>
          <h2 id="relationship-summary-title">{entity.name}</h2>
          <p>{entity.subtitle}</p>
        </div>
        <button type="button" className="modal-toggle" onClick={onClose} title="Close" aria-label="Close relationship summary"><X size={18} /></button>
      </header>
      <div className="relationship-summary-body">
        <div className="relationship-summary-portrait">{entity.portrait ? <img src={entity.portrait} alt={`${entity.name} portrait`} /> : entity.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('')}</div>
        <div className="relationship-summary-details">
          <div className="character-tags">{entity.tags.map((tag) => <span className="skill-chip flag-chip" key={tag}>{tag}</span>)}</div>
          {stats && <div className="relationship-summary-stats"><span>HP<strong>{stats.maxHP}</strong></span><span>Reiryoku<strong>{stats.maxReiryoku}</strong></span><span>Willpower<strong>{stats.maxWillpower}</strong></span><span>Armour<strong>{stats.armour}</strong></span></div>}
          {!stats && <div className="relationship-summary-attributes">{attributes.map((attribute) => <span key={attribute.name}>{attribute.name}<strong>{attribute.value.toFixed(1).replace(/\.0$/, '')}</strong></span>)}</div>}
        </div>
      </div>
      <div className="relationship-summary-factions"><h3>Faction memberships</h3>{entity.factions.length ? entity.factions.map((faction) => <span key={faction}>{faction}</span>) : <p>No recorded faction membership.</p>}</div>
      <footer><small className="relationship-token-scale-hint">Shift-scroll to resize this map token.</small><button type="button" className="dm-primary-action" onClick={onOpenSheet}>Open {entity.kind === 'Player' ? 'player sheet' : 'NPC details'}</button></footer>
    </section>
  </div>, document.body)
}
