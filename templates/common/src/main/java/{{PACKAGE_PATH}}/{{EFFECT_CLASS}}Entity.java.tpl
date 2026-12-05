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
 * 无形特效实体：只承载参数与生命周期，本身不可见，渲染由 {{EFFECT_CLASS}}Renderer 完成。
 */
public class {{EFFECT_CLASS}}Entity extends Entity {
    public static final byte MODE_BURST = 0;
    public static final byte MODE_FOLLOW = 1;

    private static final EntityDataAccessor<Integer> DATA_COLOR =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.INT);
    private static final EntityDataAccessor<Float> DATA_RADIUS =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.FLOAT);
    private static final EntityDataAccessor<Integer> DATA_DENSITY =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.INT);
    private static final EntityDataAccessor<Byte> DATA_MODE =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.BYTE);
    private static final EntityDataAccessor<Integer> DATA_TOTAL_LIFE =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.INT);
    private static final EntityDataAccessor<Integer> DATA_OWNER =
            SynchedEntityData.defineId({{EFFECT_CLASS}}Entity.class, EntityDataSerializers.INT);

    public {{EFFECT_CLASS}}Entity(EntityType<? extends {{EFFECT_CLASS}}Entity> type, Level level) {
        super(type, level);
        this.noPhysics = true;
    }

    @Override
    protected void defineSynchedData(SynchedEntityData.Builder builder) {
        builder.define(DATA_COLOR, {{COLOR_ARGB}});
        builder.define(DATA_RADIUS, {{RADIUS}}F);
        builder.define(DATA_DENSITY, {{DENSITY}});
        builder.define(DATA_MODE, {{DEFAULT_MODE}});
        builder.define(DATA_TOTAL_LIFE, {{LIFETIME}});
        builder.define(DATA_OWNER, -1);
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
        this.setRadius(tag.getFloat("Radius"));
        this.setDensity(tag.getInt("Density"));
        this.setMode(tag.getByte("Mode"));
        this.setTotalLife(tag.getInt("TotalLife"));
        this.setOwnerId(tag.getInt("Owner"));
    }

    @Override
    protected void addAdditionalSaveData(CompoundTag tag) {
        tag.putInt("Color", this.getColor());
        tag.putFloat("Radius", this.getRadius());
        tag.putInt("Density", this.getDensity());
        tag.putByte("Mode", this.getMode());
        tag.putInt("TotalLife", this.getTotalLife());
        tag.putInt("Owner", this.getOwnerId());
    }

    @Override
    public boolean isPickable() {
        return false;
    }

    @Override
    public boolean shouldRenderAtSqrDistance(double distance) {
        double range = Math.max(16.0D, this.getRadius() * 4.0D);
        return distance < range * range;
    }

    @Override
    public AABB getBoundingBoxForCulling() {
        return this.getBoundingBox().inflate(this.getRadius() + 1.0D);
    }

    public int getColor() {
        return this.entityData.get(DATA_COLOR);
    }

    public void setColor(int color) {
        this.entityData.set(DATA_COLOR, color);
    }

    public float getRadius() {
        return this.entityData.get(DATA_RADIUS);
    }

    public void setRadius(float radius) {
        this.entityData.set(DATA_RADIUS, radius);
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
}
