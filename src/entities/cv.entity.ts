import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from './user.entity';

@Entity('cv_templates')
export class CvTemplate {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column({ unique: true })
  slug: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ nullable: true })
  category: string;

  @Column({ nullable: true })
  thumbnailUrl: string;

  /** Layout variant key, e.g. classic, modern, minimal, sidebar. */
  @Column({ default: 'classic' })
  layout: string;

  /** Accent color hex. */
  @Column({ nullable: true })
  accentColor: string;

  /** Font family name. */
  @Column({ nullable: true })
  fontFamily: string;

  /** Full layout/config JSON for the template. */
  @Column({ type: 'json', nullable: true })
  config: any;

  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('resumes')
export class Resume {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column()
  title: string;

  @Column({ nullable: true })
  templateId: string;

  @ManyToOne(() => CvTemplate, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'templateId' })
  template: CvTemplate;

  /** CV content as structured JSON. */
  @Column({ type: 'json' })
  data: any;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
