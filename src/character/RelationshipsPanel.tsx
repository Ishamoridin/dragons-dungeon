import { useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Network, Plus, Trash2, X } from 'lucide-react'
import type {
  CampaignRelationshipData,
  CampaignRelationshipEdge,
  CampaignRelationshipLineStyle,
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
    if (existing) existing.factions = [...new Set([...existing.factions, group.Faction])]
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
  const suppressClickRef = useRef(false)
  const entities = useMemo(() => entitiesFor(characters, factions), [characters, factions])
  const entityById = useMemo(() => new Map(entities.map((entity) => [entity.id, entity])), [entities])
  const [mode, setMode] = useState<'inspect' | 'link'>('inspect')
  const [selectedTypeId, setSelectedTypeId] = useState(relationships.Types[0]?.Id ?? '')
  const [linkFrom, setLinkFrom] = useState<string | null>(null)
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null)
  const [selectedEntity, setSelectedEntity] = useState<RelationshipEntity | null>(null)
  const [addingType, setAddingType] = useState(false)
  const [newTypeLabel, setNewTypeLabel] = useState('')
  const [newTypeColor, setNewTypeColor] = useState('#d7a55b')
  const [newTypeStyle, setNewTypeStyle] = useState<CampaignRelationshipLineStyle>('solid')
  const [previewPositions, setPreviewPositions] = useState<Map<string, { x: number; y: number }>>(new Map())
  const positions = useMemo(() => initialPositions(entities, relationships), [entities, relationships])
  const currentPosition = (id: string) => previewPositions.get(id) ?? positions.get(id) ?? { x: 50, y: 50 }
  const types = relationships.Types.length > 0 ? relationships.Types : blankCampaignRelationships().Types
  const selectedType = types.find((type) => type.Id === selectedTypeId) ?? types[0]
  const edges = relationships.Edges.filter((edge) => entityById.has(edge.From) && entityById.has(edge.To))
  const selectedEdge = edges.find((edge) => edge.Id === selectedEdgeId) ?? null
  const layoutRows = Math.max(1, Math.ceil(entities.length / relationshipColumns(entities.length)))

  const save = (next: CampaignRelationshipData) => {
    const supplied = new Map(next.Nodes.map((node) => [node.Id, { x: node.X, y: node.Y }]))
    const cleanNodes = entities.map((entity) => {
      const position = supplied.get(entity.id) ?? previewPositions.get(entity.id) ?? positions.get(entity.id) ?? { x: 50, y: 50 }
      return { Id: entity.id, X: position.x, Y: position.y }
    })
    const validIds = new Set(entities.map((entity) => entity.id))
    onChange({
      ...next,
      Nodes: cleanNodes,
      Edges: next.Edges.filter((edge) => validIds.has(edge.From) && validIds.has(edge.To) && next.Types.some((type) => type.Id === edge.TypeId)),
    })
  }

  const pointFromPointer = (clientX: number, clientY: number) => {
    const bounds = canvasRef.current?.getBoundingClientRect()
    if (!bounds) return { x: 50, y: 50 }
    return {
      x: clamp(((clientX - bounds.left) / bounds.width) * 100, 9, 91),
      y: clamp(((clientY - bounds.top) / bounds.height) * 100, 11, 88),
    }
  }

  const handleNodeClick = (entity: RelationshipEntity) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }
    setSelectedEdgeId(null)
    if (mode === 'inspect') {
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
    const existing = edges.find((edge) => (edge.From === linkFrom && edge.To === entity.id) || (edge.From === entity.id && edge.To === linkFrom))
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
      const existing = currentPosition(entity.id)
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

  return <section className="relationships-page">
    <div className="campaign-page-heading">
      <div><p className="eyebrow">Campaign network</p><h3>Relationships</h3></div>
      <span>{entities.filter((entity) => entity.kind === 'Player').length} players · {entities.filter((entity) => entity.kind === 'NPC').length} NPCs · {edges.length} links</span>
    </div>

    <div className="relationship-toolbar">
      <div className="relationship-mode" aria-label="Relationship tool">
        <button type="button" className={mode === 'inspect' ? 'active' : ''} onClick={() => { setMode('inspect'); setLinkFrom(null) }}>Move / inspect</button>
        <button type="button" className={mode === 'link' ? 'active' : ''} onClick={() => { setMode('link'); setLinkFrom(null) }}><Network size={15} />Link characters</button>
        <button type="button" onClick={() => {
          const arranged = arrangedPositions(entities)
          save({ ...relationships, Nodes: entities.map((entity) => ({ Id: entity.id, X: arranged.get(entity.id)!.x, Y: arranged.get(entity.id)!.y })) })
          setPreviewPositions(new Map())
        }}>Auto arrange</button>
      </div>
      <p>{mode === 'link' ? linkFrom ? `Choose the other character for ${entityById.get(linkFrom)?.name}.` : `Choose the first character to connect with “${selectedType?.Label}”.` : 'Drag characters to arrange the map. Select a character to open its summary.'}</p>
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
        {addingType && <div className="relationship-type-form">
          <label>Name<input value={newTypeLabel} onChange={(event) => setNewTypeLabel(event.currentTarget.value)} maxLength={32} /></label>
          <div><label>Colour<input type="color" value={newTypeColor} onChange={(event) => setNewTypeColor(event.currentTarget.value)} /></label><label>Line<select value={newTypeStyle} onChange={(event) => setNewTypeStyle(event.currentTarget.value as CampaignRelationshipLineStyle)}><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option><option value="double">Double</option></select></label></div>
          <button type="button" className="dm-primary-action" disabled={!newTypeLabel.trim()} onClick={addType}>Add to palette</button>
        </div>}
        <div className="relationship-key"><span className="relationship-key-player" />Player<span className="relationship-key-npc" />NPC</div>
      </aside>

      <div className="relationship-canvas" ref={canvasRef} aria-label={`${campaignName} relationship map`} style={{ minHeight: `${Math.max(560, layoutRows * 126 + 40)}px` }}>
        {entities.length === 0 && <div className="relationship-empty"><Network size={28} /><strong>No characters to map</strong><span>Add players or NPCs to this campaign first.</span></div>}
        <svg className="relationship-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Relationship connections">
          {edges.map((edge) => {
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
        {entities.map((entity) => {
          const position = currentPosition(entity.id)
          return <button
            type="button"
            key={entity.id}
            className={`relationship-node ${entity.kind.toLowerCase()} ${linkFrom === entity.id ? 'link-source' : ''}`}
            style={{ left: `${position.x}%`, top: `${position.y}%` }}
            onClick={() => handleNodeClick(entity)}
            onPointerDown={(event) => handlePointerDown(event, entity.id)}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => { dragRef.current = null; setPreviewPositions(new Map()) }}
            aria-label={`${entity.kind}: ${entity.name}`}
            title={entity.name}
          >
            <span className="relationship-avatar">{entity.portrait ? <img src={entity.portrait} alt="" /> : entity.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('')}</span>
            <strong>{entity.name}</strong>
            <small>{entity.kind}</small>
          </button>
        })}
      </div>
    </div>

    {selectedEdge && <section className="relationship-edge-editor" aria-label="Selected relationship">
      <div><strong>{entityById.get(selectedEdge.From)?.name}</strong><span>to</span><strong>{entityById.get(selectedEdge.To)?.name}</strong></div>
      <label>Relationship type<select value={selectedEdge.TypeId} onChange={(event) => updateEdge({ TypeId: event.currentTarget.value })}>{types.map((type) => <option key={type.Id} value={type.Id}>{type.Label}</option>)}</select></label>
      <label>Line note<input key={selectedEdge.Id} defaultValue={selectedEdge.Label ?? ''} maxLength={48} placeholder="Optional context" onBlur={(event) => updateEdge({ Label: event.currentTarget.value })} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} /></label>
      <button type="button" className="icon-button danger" title="Delete relationship" aria-label="Delete relationship" onClick={removeEdge}><Trash2 size={17} /></button>
    </section>}

    {selectedEntity && <EntitySummaryModal entity={selectedEntity} onClose={() => setSelectedEntity(null)} onOpenSheet={() => {
      if (selectedEntity.record) onOpenPlayerSheet(selectedEntity.record.Id)
      else if (selectedEntity.npc) onOpenNpc(selectedEntity.npc)
      setSelectedEntity(null)
    }} />}
  </section>
}

function EntitySummaryModal({ entity, onClose, onOpenSheet }: { entity: RelationshipEntity; onClose: () => void; onOpenSheet: () => void }) {
  const stats = entity.record?.Essence ? computeEssenceStats(entity.record.Essence) : null
  const attributes = entity.npc
    ? [entity.npc.Strength, entity.npc.Dexterity, entity.npc.Constitution, entity.npc.Mental, entity.npc.Social, entity.npc.Mana].map((attribute, index) => ({ name: ['Strength', 'Dexterity', 'Constitution', 'Mental', 'Social', 'Mana'][index], value: attribute.value }))
    : entity.record ? Object.entries(entity.record.Attributes).map(([name, attribute]) => ({ name, value: attribute.value })) : []

  return createPortal(<div className="dm-modal-backdrop dm-modal-backdrop-secondary" onClick={onClose}>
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
      <footer><button type="button" className="dm-primary-action" onClick={onOpenSheet}>Open {entity.kind === 'Player' ? 'player sheet' : 'NPC details'}</button></footer>
    </section>
  </div>, document.body)
}
