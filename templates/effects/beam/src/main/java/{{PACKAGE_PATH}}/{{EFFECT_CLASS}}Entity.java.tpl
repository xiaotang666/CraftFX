package {{PACKAGE}};

import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.syncher.EntityDataAccessor;
import net.minecraft.network.syncher.EntityDataSerializers;
import net.minecraft.network.syncher.SynchedEntityData;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.level.Level;
import net.minecraft.world.phys.AABB;

/**
 * 无形光束实体：承载定向光束的矩阵参数与生命周期，绘制由 {{EFFECT_CLASS}}Renderer 完成。
 */
public class {{EFFECT_CLASS}}Entity extends Entity {
    public static final byte MODE_BURST = 0;
    public static final byte MODE_FOLLOW = 1;

    private static final EntityDataAccessor<Integer> DATA_COLOR =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.INT);
    private static final EntityDataAccessor<Integer> DATA_DENSITY =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.INT);
    private static final EntityDataAccessor<Byte> DATA_MODE =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.BYTE);
    private static final EntityDataAccessor<Integer> DATA_TOTAL_LIFE =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.INT);
    private static final EntityDataAccessor<Integer> DATA_OWNER =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.INT);
    private static final EntityDataAccessor<Float> DATA_OFFSET_X =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.FLOAT);
    private static final EntityDataAccessor<Float> DATA_OFFSET_Y =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.FLOAT);
    private static final EntityDataAccessor<Float> DATA_OFFSET_Z =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.FLOAT);
    private static final EntityDataAccessor<Float> DATA_YAW =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.FLOAT);
    private static final EntityDataAccessor<Float> DATA_PITCH =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.FLOAT);
    private static final EntityDataAccessor<Float> DATA_LENGTH =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.FLOAT);
    private static final EntityDataAccessor<Float> DATA_WIDTH =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.FLOAT);

    public {{EFFECT_CLASS}}Entity(EntityType<? extends {{EFFECT_CLASS}}Entity> type, Level level) {
        super(type, level);
        this.noPhysics = true;
    }

    @Override
    protected void defineSynchedData(SynchedEntityData.Builder builder) {
        builder.define(DATA_COLOR, {{COLOR_ARGB}});
        builder.define(DATA_DENSITY, {{DENSITY}});
        builder.define(DATA_MODE, {{DEFAULT_MODE}});
        builder.define(DATA_TOTAL_LIFE, {{LIFETIME}});
        builder.define(DATA_OWNER, -1);
        builder.define(DATA_OFFSET_X, {{OFFSET_X}}F);
        builder.define(DATA_OFFSET_Y, {{OFFSET_Y}}F);
        builder.define(DATA_OFFSET_Z, {{OFFSET_Z}}F);
        builder.define(DATA_YAW, {{YAW}}F);
        builder.define(DATA_PITCH, {{PITCH}}F);
        builder.define(DATA_LENGTH, {{LENGTH}}F);
        builder.define(DATA_WIDTH, {{WIDTH}}F);
    }

    @Override
    public void tick() {
        super.tick();
        if (this.level().isClientSide()) {
            return;
        }
        if (this.tickCount >= this.getTotalLife()) {
            this.discard();
            return;
        }
        if (this.getMode() == MODE_FOLLOW) {
            Entity owner = this.level().getEntity(this.getOwnerId());
            if (owner != null && owner.isAlive()) {
                this.setPos(owner.getX(), owner.getY(), owner.getZ());
            }
        }
    }

    @Override
    protected void readAdditionalSaveData(CompoundTag tag) {
        this.setColor(tag.getInt("Color"));
        this.setDensity(tag.getInt("Density"));
        this.setMode(tag.getByte("Mode"));
        this.setTotalLife(tag.getInt("TotalLife"));
        this.setOwnerId(tag.getInt("Owner"));
        this.setOffsetX(tag.getFloat("OffsetX"));
        this.setOffsetY(tag.getFloat("OffsetY"));
        this.setOffsetZ(tag.getFloat("OffsetZ"));
        this.setYaw(tag.getFloat("Yaw"));
        this.setPitch(tag.getFloat("Pitch"));
        this.setLength(tag.getFloat("Length"));
        this.setWidth(tag.getFloat("Width"));
    }

    @Override
    protected void addAdditionalSaveData(CompoundTag tag) {
        tag.putInt("Color", this.getColor());
        tag.putInt("Density", this.getDensity());
        tag.putByte("Mode", this.getMode());
        tag.putInt("TotalLife", this.getTotalLife());
        tag.putInt("Owner", this.getOwnerId());
        tag.putFloat("OffsetX", this.getOffsetX());
        tag.putFloat("OffsetY", this.getOffsetY());
        tag.putFloat("OffsetZ", this.getOffsetZ());
        tag.putFloat("Yaw", this.getYaw());
        tag.putFloat("Pitch", this.getPitch());
        tag.putFloat("Length", this.getLength());
        tag.putFloat("Width", this.getWidth());
    }

    @Override
    public boolean isPickable() {
        return false;
    }

    @Override
    public boolean shouldRenderAtSqrDistance(double distance) {
        double reach = Math.abs(this.getOffsetX()) + Math.abs(this.getOffsetY()) + Math.abs(this.getOffsetZ())
                + this.getLength() + this.getWidth();
        double range = Math.max(16.0D, reach + 4.0D);
        return distance < range * range;
    }

    @Override
    public AABB getBoundingBoxForCulling() {
        double reach = Math.abs(this.getOffsetX()) + Math.abs(this.getOffsetY()) + Math.abs(this.getOffsetZ())
                + this.getLength() + this.getWidth() + 2.0D;
        return this.getBoundingBox().inflate(reach);
    }

    public int getColor() {
        return this.entityData.get(DATA_COLOR);
    }

    public void setColor(int color) {
        this.entityData.set(DATA_COLOR, color);
    }

    public int getDensity() {
        return this.entityData.get(DATA_DENSITY);
    }

    public void setDensity(int density) {
        this.entityData.set(DATA_DENSITY, density);
    }

    public byte getMode() {
        return this.entityData.get(DATA_MODE);
    }

    public void setMode(byte mode) {
        this.entityData.set(DATA_MODE, mode);
    }

    public int getTotalLife() {
        return this.entityData.get(DATA_TOTAL_LIFE);
    }

    public void setTotalLife(int totalLife) {
        this.entityData.set(DATA_TOTAL_LIFE, totalLife);
    }

    public int getOwnerId() {
        return this.entityData.get(DATA_OWNER);
    }

    public void setOwnerId(int ownerId) {
        this.entityData.set(DATA_OWNER, ownerId);
    }

    public float getOffsetX() {
        return this.entityData.get(DATA_OFFSET_X);
    }

    public void setOffsetX(float offsetX) {
        this.entityData.set(DATA_OFFSET_X, offsetX);
    }

    public float getOffsetY() {
        return this.entityData.get(DATA_OFFSET_Y);
    }

    public void setOffsetY(float offsetY) {
        this.entityData.set(DATA_OFFSET_Y, offsetY);
    }

    public float getOffsetZ() {
        return this.entityData.get(DATA_OFFSET_Z);
    }

    public void setOffsetZ(float offsetZ) {
        this.entityData.set(DATA_OFFSET_Z, offsetZ);
    }

    public float getYaw() {
        return this.entityData.get(DATA_YAW);
    }

    public void setYaw(float yaw) {
        this.entityData.set(DATA_YAW, yaw);
    }

    public float getPitch() {
        return this.entityData.get(DATA_PITCH);
    }

    public void setPitch(float pitch) {
        this.entityData.set(DATA_PITCH, pitch);
    }

    public float getLength() {
        return this.entityData.get(DATA_LENGTH);
    }

    public void setLength(float length) {
        this.entityData.set(DATA_LENGTH, length);
    }

    public float getWidth() {
        return this.entityData.get(DATA_WIDTH);
    }

    public void setWidth(float width) {
        this.entityData.set(DATA_WIDTH, width);
    }
}
