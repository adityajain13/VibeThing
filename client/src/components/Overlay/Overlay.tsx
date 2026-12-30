import styles from './Overlay.module.css'

interface OverlayProps {
  title: string
  note?: string
  /** A Material icon name, or a picture */
  icon?: string
  image?: string
  spinner?: boolean
}

/** Full-screen message over the app: icon or spinner, title, optional note */
const Overlay: React.FC<OverlayProps> = ({ title, note, icon, image, spinner }) => (
  <div className={styles.overlay}>
    {image && <img src={image} alt="" />}
    {icon && <span className="material-icons">{icon}</span>}
    {spinner && <div className={styles.spinner} />}
    <p className={styles.title}>{title}</p>
    {note && <p className={styles.note}>{note}</p>}
  </div>
)

export default Overlay
